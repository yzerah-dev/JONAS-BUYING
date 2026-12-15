// Google Drive (lecture seule) : retrouver les documents existants d'un produit (die cut, ancien pack…)
// d'après sa réf. JONAS, sa réf. fournisseur et son EAN, dans « Mon Drive » et les Drive partagés.
// Connexion Google de l'utilisateur dans le navigateur (Google Identity Services) : aucun secret côté serveur.
import type { PackFileKind, Product } from '../data/types';

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime?: string;
  webViewLink?: string;
  /** Dossier d'origine (si trouvé via un dossier au nom du produit) */
  folder?: string;
  /** Classement proposé */
  kind: DriveKind;
  /** Terme qui a permis de le trouver (réf., EAN…) */
  match: string;
}

const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const API = 'https://www.googleapis.com/drive/v3';
/** Au-delà, le fichier n'est pas importé (lien vers le Drive seulement) */
export const DRIVE_MAX = 60 * 1024 * 1024;

type TokenClient = { requestAccessToken: (o?: { prompt?: string }) => void };
export type Gis = {
  accounts: {
    oauth2: {
      initTokenClient: (c: {
        client_id: string;
        scope: string;
        callback: (r: { access_token?: string; error?: string }) => void;
        error_callback?: (e: { type?: string; message?: string }) => void;
      }) => TokenClient;
    };
  };
};

let token: { value: string; until: number } | null = null;
let gisLoading: Promise<Gis> | null = null;

export function loadGis(): Promise<Gis> {
  const w = window as unknown as { google?: Gis };
  if (w.google?.accounts?.oauth2) return Promise.resolve(w.google);
  gisLoading ??= new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client';
    sc.async = true;
    sc.onload = () => (w.google?.accounts?.oauth2 ? resolve(w.google) : reject(new Error('gis')));
    sc.onerror = () => {
      gisLoading = null;
      reject(new Error('gis'));
    };
    document.head.appendChild(sc);
  });
  return gisLoading;
}

/** Jeton d'accès Google (fenêtre de connexion Google la première fois ; gardé ~1 h pour la session) */
export async function driveToken(clientId: string): Promise<string> {
  if (token && token.until > Date.now()) return token.value;
  const v = await requestToken(clientId, SCOPE);
  token = { value: v, until: Date.now() + 50 * 60 * 1000 };
  return v;
}

export function requestToken(clientId: string, scope: string): Promise<string> {
  return loadGis().then(
    (gis) =>
      new Promise((resolve, reject) => {
        // Fenêtre Google fermée, bloquée ou sans réponse : on n'attend pas indéfiniment
        const timer = setTimeout(() => reject(new Error('timeout')), 90_000);
        const done = (f: () => void) => (clearTimeout(timer), f());
        gis.accounts.oauth2
          .initTokenClient({
            client_id: clientId,
            scope,
            callback: (r) => done(() => (r.access_token ? resolve(r.access_token) : reject(new Error(r.error || 'refused')))),
            error_callback: (e) => done(() => reject(new Error(e?.type === 'popup_closed' ? 'popup_closed' : e?.type === 'popup_failed_to_open' ? 'popup_blocked' : 'refused'))),
          })
          .requestAccessToken({ prompt: '' });
      }),
  );
}

/** Partage des fichiers laissés dans Drive (autorisation « gérer les partages » demandée seulement à ce moment-là) */
const SHARE_SCOPE = 'https://www.googleapis.com/auth/drive';
let shareTok: { value: string; until: number } | null = null;
export async function driveShareToken(clientId: string): Promise<string> {
  if (shareTok && shareTok.until > Date.now()) return shareTok.value;
  const v = await requestToken(clientId, SHARE_SCOPE);
  shareTok = { value: v, until: Date.now() + 50 * 60 * 1000 };
  return v;
}

/** Donne la lecture d'un fichier Drive : au domaine de l'équipe et à des adresses précises (sans e-mail de Google) */
export async function shareDriveFile(tok: string, fileId: string, to: { domain?: string; emails: string[] }): Promise<{ ok: number; failed: string[] }> {
  const targets = [...(to.domain ? [{ type: 'domain', domain: to.domain }] : []), ...to.emails.map((e) => ({ type: 'user', emailAddress: e }))];
  let ok = 0;
  const failed: string[] = [];
  for (const t of targets) {
    const r = await fetch(`${API}/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true&sendNotificationEmail=false`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'reader', ...t }),
    }).catch(() => null);
    if (r?.ok) ok++;
    else failed.push('domain' in t ? String(t.domain) : String(t.emailAddress));
  }
  return { ok, failed };
}

const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const DIECUT = /die[\s_.-]?cut|dieline|die[\s_.-]?line|d[ée]coupe|gabarit|cutting|刀模|刀版/i;
const FOLDER = 'application/vnd.google-apps.folder';

/** Termes recherchés pour un produit : réf. JONAS, réf. fournisseur, EAN (sans doublon, 3 caractères au moins) */
export function searchTerms(p: Pick<Product, 'ref' | 'supplierRef' | 'ean'>): string[] {
  return [...new Set([p.ref, p.supplierRef ?? '', p.ean ?? ''].map((t) => t.trim()).filter((t) => t.length >= 3))];
}

/** Classement d'un fichier importé : fichiers du pack, photo du produit, ou document qualité (FDS, certificat, rapport d'essai…) */
export type DriveKind = Extract<PackFileKind, 'pack' | 'diecut' | 'oldpack'> | 'photo' | 'fds' | 'certificat' | 'test' | 'document';
const FDS = /\b(m?sds|fds|safety data|fiche de (donn[ée]es de )?s[ée]curit[ée]|安全技术说明书|安全数据表)/i;
const CERT = /certifi|\bcoc\b|\bdoc\b|d[ée]claration|declaration|conformit/i;
const TEST = /test|rapport|report|\bsgs\b|intertek|bureau veritas|\bbv\b|t[üu]v|\bcti\b|检测|测试/i;
const ART = /artwork|\bpack|\bai\b|maquette|\bbat\b|print/i;
const IMG = /\.(jpe?g|png|webp|gif|heic)$/i;

/** Die cut, FDS, certificat, rapport d'essai d'après le nom (ou le dossier) ; une image hors artwork est une photo ; sinon ancien pack */
export const guessKind = (name: string, folder = ''): DriveKind => {
  const t = `${name} ${folder}`;
  if (DIECUT.test(t)) return 'diecut';
  if (FDS.test(name)) return 'fds';
  if (TEST.test(name)) return 'test';
  if (CERT.test(name)) return 'certificat';
  if (IMG.test(name) && !ART.test(name)) return 'photo';
  return 'oldpack';
};

export async function list(tok: string, q: string, pageSize = 50): Promise<{ id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string }[]> {
  const params = new URLSearchParams({
    q,
    pageSize: String(pageSize),
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    corpora: 'allDrives',
    orderBy: 'modifiedTime desc',
  });
  const r = await fetch(`${API}/files?${params}`, { headers: { Authorization: `Bearer ${tok}` } });
  if (r.status === 401) {
    token = null;
    throw new Error('auth');
  }
  if (!r.ok) throw new Error(`drive ${r.status}`);
  return ((await r.json()) as { files?: [] }).files ?? [];
}

/**
 * Fichiers du Drive dont le nom contient la réf. JONAS, la réf. fournisseur ou l'EAN du produit ;
 * un dossier à ce nom est ouvert (fichiers directement dedans). Les documents Google natifs sont ignorés.
 */
export async function searchProductDocs(tok: string, p: Pick<Product, 'ref' | 'supplierRef' | 'ean'>): Promise<DriveFile[]> {
  const out = new Map<string, DriveFile>();
  const add = (f: { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string }, match: string, folder?: string) => {
    if (f.mimeType.startsWith('application/vnd.google-apps') || out.has(f.id)) return;
    out.set(f.id, {
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      size: Number(f.size ?? 0),
      modifiedTime: f.modifiedTime,
      webViewLink: f.webViewLink,
      folder,
      kind: guessKind(f.name, folder),
      match,
    });
  };
  for (const term of searchTerms(p)) {
    const found = await list(tok, `name contains '${esc(term)}' and trashed = false`);
    for (const f of found) {
      if (f.mimeType === FOLDER) {
        for (const c of await list(tok, `'${f.id}' in parents and trashed = false`, 100)) if (c.mimeType !== FOLDER) add(c, term, f.name);
      } else add(f, term);
    }
  }
  return [...out.values()];
}

/** Contenu d'un fichier du Drive */
export async function downloadDriveFile(tok: string, f: Pick<DriveFile, 'id' | 'mimeType'>): Promise<Blob> {
  const r = await fetch(`${API}/files/${encodeURIComponent(f.id)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${tok}` } });
  if (!r.ok) throw new Error(`drive ${r.status}`);
  const b = await r.blob();
  return b.type ? b : new Blob([b], { type: f.mimeType });
}
