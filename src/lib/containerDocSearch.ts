// « Rechercher docs » d'un conteneur : BL, Packing List, Facture, Telex release retrouvés dans Gmail (pièces jointes)
// et dans Google Drive, d'après le n° de conteneur, le n° de booking et les commandes. Connexion Google de l'utilisateur
// dans le navigateur (lecture seule) ; rien n'est modifié dans Gmail ni dans Drive.
import type { State } from '../data/store';
import type { Container } from '../data/types';
import { list, requestToken } from './drive';
import { fileMime } from './files';

export type CtnDoc = 'BL.pdf' | 'Packing List.xlsx' | 'Invoice.pdf' | 'Telex Release.pdf';
export const CTN_DOCS: CtnDoc[] = ['BL.pdf', 'Packing List.xlsx', 'Invoice.pdf', 'Telex Release.pdf'];

export interface FoundDoc {
  key: string;
  source: 'gmail' | 'drive';
  name: string;
  mimeType: string;
  size: number;
  date?: string;
  /** Gmail : objet et expéditeur du mail */
  subject?: string;
  from?: string;
  /** Lien pour l'ouvrir (Gmail ou Drive) */
  link?: string;
  guess: CtnDoc | '';
  match: string;
  /** Pour le téléchargement */
  messageId?: string;
  attachmentId?: string;
  driveId?: string;
}

/** Type de document d'après le nom du fichier (et l'objet du mail) */
export function guessDoc(name: string, subject = ''): CtnDoc | '' {
  const s = `${name} ${subject}`;
  if (/telex|surrender|电放/i.test(s)) return 'Telex Release.pdf';
  if (/packing|\bP\/?L\b|装箱/i.test(name)) return 'Packing List.xlsx';
  if (/invoice|facture|\bC\/?I\b|发票/i.test(name)) return 'Invoice.pdf';
  if (/\bB\/?L\b|bill of lading|提单|\bHBL\b|\bMBL\b/i.test(s)) return 'BL.pdf';
  return '';
}

/** Termes cherchés : n° de conteneur, booking, références, commandes (n° JONAS et PO) */
export function containerTerms(s: State, c: Container): string[] {
  const pfs = [...new Set(c.allocations.map((a) => a.proformaId))].map((id) => s.proformas.find((p) => p.id === id)).filter(Boolean);
  const t = [c.number, c.bookingNo, c.supplierRef, c.clientRef, ...pfs.flatMap((p) => [p!.id, p!.poNumber])];
  return [...new Set(t.map((x) => (x ?? '').trim()).filter((x) => x.length >= 5))].slice(0, 8);
}

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';
// Une seule autorisation Google pour les deux (deux fenêtres en même temps se bloquent l'une l'autre)
const SCOPES = 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/drive.readonly';
let docsTok: { value: string; until: number } | null = null;
let pending: Promise<string> | null = null;
export async function docsToken(clientId: string): Promise<string> {
  if (docsTok && docsTok.until > Date.now()) return docsTok.value;
  pending ??= requestToken(clientId, SCOPES)
    .then((v) => {
      docsTok = { value: v, until: Date.now() + 50 * 60 * 1000 };
      return v;
    })
    .finally(() => (pending = null));
  return pending;
}
const gmailToken = docsToken;

type Part = { filename?: string; mimeType?: string; body?: { attachmentId?: string; size?: number }; parts?: Part[] };
const flat = (p?: Part): Part[] => (p ? [p, ...(p.parts ?? []).flatMap(flat)] : []);
const header = (h: { name: string; value: string }[] | undefined, n: string) => h?.find((x) => x.name.toLowerCase() === n)?.value ?? '';

async function searchGmail(clientId: string, terms: string[]): Promise<FoundDoc[]> {
  const tok = await gmailToken(clientId);
  const H = { Authorization: `Bearer ${tok}` };
  const q = `has:attachment newer_than:1y (${terms.map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ')})`;
  const r = await fetch(`${GMAIL}/messages?${new URLSearchParams({ q, maxResults: '25' })}`, { headers: H });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'auth' : `gmail ${r.status}`);
  const ids = (((await r.json()) as { messages?: { id: string }[] }).messages ?? []).map((m) => m.id);
  const out: FoundDoc[] = [];
  // Messages lus en parallèle (par paquets de 8) : quelques secondes au lieu d'un mail après l'autre
  const msgs: ({ id: string } & Record<string, unknown>)[] = [];
  for (let i = 0; i < ids.length; i += 8)
    msgs.push(
      ...(
        await Promise.all(
          ids.slice(i, i + 8).map((id) =>
            fetch(`${GMAIL}/messages/${id}?format=full`, { headers: H }).then(
              (x) => (x.ok ? x.json() : null),
              () => null,
            ),
          ),
        )
      ).filter(Boolean),
    );
  for (const m of msgs as { id: string; threadId?: string; snippet?: string; internalDate?: string; payload?: Part & { headers?: { name: string; value: string }[] } }[]) {
    const id = m.id;
    const hs = m.payload?.headers;
    const subject = header(hs, 'subject');
    const from = header(hs, 'from');
    const text = `${subject} ${m.snippet ?? ''}`;
    const match = terms.find((t) => text.toUpperCase().includes(t.toUpperCase())) ?? terms[0];
    for (const p of flat(m.payload)) {
      if (!p.filename || !p.body?.attachmentId || (/\.(png|gif|jpe?g)$/i.test(p.filename) && (p.body.size ?? 0) < 60_000)) continue; // logos de signature
      out.push({
        key: `g:${id}:${p.body.attachmentId.slice(0, 24)}:${p.filename}`,
        source: 'gmail',
        name: p.filename,
        mimeType: fileMime(p.mimeType ?? '', p.filename) || 'application/octet-stream',
        size: p.body.size ?? 0,
        date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : undefined,
        subject,
        from,
        link: `https://mail.google.com/mail/#all/${m.threadId}`,
        guess: guessDoc(p.filename, subject),
        match,
        messageId: id,
        attachmentId: p.body.attachmentId,
      });
    }
  }
  return out;
}

async function searchDrive(clientId: string, terms: string[]): Promise<FoundDoc[]> {
  const tok = await docsToken(clientId);
  const out = new Map<string, FoundDoc>();
  const lists = await Promise.all(
    terms.map((term) => list(tok, `name contains '${term.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and trashed = false`, 30).then((fs) => fs.map((f) => ({ f, term })))),
  );
  for (const { f, term } of lists.flat()) {
    {
      if (f.mimeType.startsWith('application/vnd.google-apps') || out.has(f.id)) continue;
      out.set(f.id, {
        key: `d:${f.id}`,
        source: 'drive',
        name: f.name,
        mimeType: f.mimeType,
        size: Number(f.size ?? 0),
        date: f.modifiedTime,
        link: f.webViewLink,
        guess: guessDoc(f.name),
        match: term,
        driveId: f.id,
      });
    }
  }
  return [...out.values()];
}

const within = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
const why = (e: unknown) => {
  const m = (e as Error)?.message;
  return m === 'auth' ? 'accès refusé' : m === 'timeout' ? 'trop long, réessayez' : 'recherche impossible';
};

/** Recherche dans Gmail et Drive : autorisation Google d'abord (une fenêtre), puis les deux sources en parallèle, 45 s au plus */
export async function searchContainerDocs(clientId: string, terms: string[]): Promise<{ docs: FoundDoc[]; errors: string[] }> {
  await docsToken(clientId);
  const errors: string[] = [];
  const [g, d] = await Promise.all([
    within(searchGmail(clientId, terms), 45_000).catch((e) => (errors.push(`Gmail : ${why(e)}`), [] as FoundDoc[])),
    within(searchDrive(clientId, terms), 45_000).catch((e) => (errors.push(`Drive : ${why(e)}`), [] as FoundDoc[])),
  ]);
  const docs = [...g, ...d].sort((a, b) => Number(!a.guess) - Number(!b.guess) || (b.date ?? '').localeCompare(a.date ?? ''));
  return { docs, errors };
}

/** Contenu du fichier trouvé (pièce jointe Gmail ou fichier Drive) */
export async function fetchFoundDoc(clientId: string, f: FoundDoc): Promise<Blob> {
  if (f.source === 'gmail') {
    const tok = await gmailToken(clientId);
    const r = await fetch(`${GMAIL}/messages/${f.messageId}/attachments/${f.attachmentId}`, { headers: { Authorization: `Bearer ${tok}` } });
    if (!r.ok) throw new Error(`gmail ${r.status}`);
    const b64 = ((await r.json()) as { data: string }).data.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: f.mimeType });
  }
  const tok = await docsToken(clientId);
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.driveId!)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${tok}` } });
  if (!r.ok) throw new Error(`drive ${r.status}`);
  return r.blob();
}
