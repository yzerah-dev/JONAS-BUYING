// Client Supabase de la plateforme : connexion, chargement, envoi des modifications, temps réel, fichiers.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { remoteConfig, type Collection, type Doc } from './remote';
import { mergeForSend } from './syncMerge';

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  client ??= createClient(remoteConfig.url, remoteConfig.key, {
    // PKCE : le lien e-mail revient avec ?code=… (compatible HashRouter, qui occupe le « # »)
    auth: { persistSession: true, autoRefreshToken: true, flowType: 'pkce', detectSessionInUrl: true },
  });
  return client;
}

export interface Member {
  app_user_id: string;
  role: string;
  supplier_id: string | null;
  forwarder: string | null;
}

/** Compte connecté → utilisateur de l'application (table members) */
export async function currentMember(): Promise<Member | null> {
  const { data: u } = await supabase().auth.getUser();
  if (!u.user) return null;
  const { data } = await supabase().from('members').select('app_user_id, role, supplier_id, forwarder').eq('user_id', u.user.id).maybeSingle();
  return (data as Member | null) ?? null;
}

/** Tous les documents visibles par l'utilisateur (selon ses droits), par pages de 1 000 */
/** Numéros de proforma déjà pris en base (au moment d'enregistrer une nouvelle commande) ; [] hors mode partagé ou en cas d'erreur */
export async function takenProformaIds(): Promise<string[]> {
  try {
    const { remoteEnabled } = await import('./remote');
    if (!remoteEnabled()) return [];
    const { data, error } = await supabase().from('docs').select('id').eq('collection', 'proformas').like('id', 'PF-%').limit(5000);
    if (error) return [];
    return (data ?? []).map((d) => (d as { id: string }).id);
  } catch {
    return [];
  }
}

export async function loadDocs(): Promise<Doc[]> {
  const out: Doc[] = [];
  for (let from = 0; ; from += 1000) {
    // Ordre stable : sans tri, une ligne modifiée pendant le chargement peut être sautée ou lue deux fois
    const { data, error } = await supabase()
      .from('docs')
      .select('collection, id, data')
      .order('collection')
      .order('id')
      .range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as Doc[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/**
 * Envoie les objets modifiés et supprimés.
 * Chaque document est fusionné champ par champ avec sa version actuelle en base (`prev` = notre dernière version
 * commune) : une copie locale un peu ancienne n'efface plus ce qu'un autre (ou un autre onglet) a ajouté entre-temps.
 */
export async function pushDocs(
  upserts: (Doc & { prev?: unknown })[],
  deletes: { collection: Collection; id: string }[],
  onSent?: (key: string, sent: unknown, local: unknown) => void,
  onConflict?: (c: { collection: Collection; id: string; fields: string[] }) => void,
) {
  // Journal : ajout seul (la base refuse toute modification d'une entrée existante)
  const journal = upserts.filter((d) => d.collection === 'journal').map(({ collection, id, data }) => ({ collection, id, data }));
  const raw = upserts.filter((d) => d.collection !== 'journal');
  // Versions actuelles en base, pour la fusion
  const server = new Map<string, unknown>();
  const byCol = new Map<Collection, string[]>();
  for (const d of raw) byCol.set(d.collection, [...(byCol.get(d.collection) ?? []), d.id]);
  for (const [collection, ids] of byCol)
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabase()
        .from('docs')
        .select('id, data')
        .eq('collection', collection)
        .in('id', ids.slice(i, i + 200));
      if (error) throw error;
      for (const r of (data ?? []) as { id: string; data: unknown }[]) server.set(`${collection}|${r.id}`, r.data);
    }
  const others = raw.map((d) => {
    const key = `${d.collection}|${d.id}`;
    // Modifié en même temps par quelqu'un d'autre : les champs qui engagent JONAS gardent sa version, on prévient
    const m = server.has(key) ? mergeForSend(d.collection, d.prev, d.data, server.get(key)) : { data: d.data, conflicts: [] as string[] };
    const data = m.data;
    if (m.conflicts.length) onConflict?.({ collection: d.collection, id: d.id, fields: m.conflicts });
    onSent?.(key, data, d.data);
    return { collection: d.collection, id: d.id, data };
  });
  // Données d'abord, journal ensuite : une action refusée par la base n'apparaît pas au journal
  for (let i = 0; i < others.length; i += 500) {
    const { error } = await supabase()
      .from('docs')
      .upsert(others.slice(i, i + 500), { onConflict: 'collection,id' });
    if (error) throw error;
  }
  if (journal.length) {
    // Insert simple (pas d'upsert : la base n'autorise que l'ajout). Si une entrée est déjà en base
    // (nouvel essai après une coupure), on les reprend une par une en ignorant les doublons.
    const { error } = await supabase().from('docs').insert(journal);
    if (error?.code === '23505') {
      for (const d of journal) {
        const { error: e } = await supabase().from('docs').insert(d);
        if (e && e.code !== '23505') throw e;
      }
    } else if (error) throw error;
  }
  for (const d of deletes) {
    const { error } = await supabase().from('docs').delete().eq('collection', d.collection).eq('id', d.id);
    if (error) throw error;
  }
}

/** Modifications des autres utilisateurs, en temps réel */
export function subscribeDocs(onChange: (c: { collection: Collection; id: string; data: unknown | null }) => void) {
  const ch = supabase()
    .channel('docs')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, (p) => {
      const row = (p.new && Object.keys(p.new).length ? p.new : p.old) as { collection: Collection; id: string; data?: unknown };
      onChange({ collection: row.collection, id: row.id, data: p.eventType === 'DELETE' ? null : (row.data ?? null) });
    })
    .subscribe();
  return () => {
    supabase().removeChannel(ch);
  };
}

/** Fichiers partagés (bucket privé « files ») */
/**
 * Envoi d'un fichier dans le stockage partagé, avec progression.
 * Petits fichiers : un seul envoi. Gros fichiers : envoi par morceaux de 6 Mo (reprise automatique d'un morceau
 * coupé, jusqu'à 5 essais), adapté aux connexions lentes ou instables. Une connexion muette plus de 2 min est abandonnée.
 */
export async function putRemoteFile(id: string, blob: Blob, onProgress?: (loaded: number) => void) {
  const token = await Promise.race([
    supabase()
      .auth.getSession()
      .then((r) => r.data.session?.access_token),
    new Promise<undefined>((_, rej) => setTimeout(() => rej(new Error('Session bloquée : rechargez la page puis réessayez')), 15000)),
  ]);
  if (!token) throw new Error('Session expirée : reconnectez-vous');
  const type = blob.type || 'application/octet-stream';
  const auth = { apikey: remoteConfig.key, Authorization: `Bearer ${token}` };
  if (blob.size <= CHUNK) {
    await xhr('POST', `${remoteConfig.url}/storage/v1/object/files/${id.split('/').map(encodeURIComponent).join('/')}`, blob, { ...auth, 'x-upsert': 'true', 'Content-Type': type }, onProgress);
    return;
  }
  // Envoi par morceaux (protocole TUS du stockage Supabase)
  const b64 = (v: string) => btoa(unescape(encodeURIComponent(v)));
  const tus = { ...auth, 'Tus-Resumable': '1.0.0', 'x-upsert': 'true' };
  const created = await fetch(`${remoteConfig.url}/storage/v1/upload/resumable`, {
    method: 'POST',
    headers: {
      ...tus,
      'Upload-Length': String(blob.size),
      'Upload-Metadata': `bucketName ${b64('files')},objectName ${b64(id)},contentType ${b64(type)},cacheControl ${b64('3600')}`,
    },
  });
  const loc = created.headers.get('Location');
  if (!created.ok || !loc) throw new Error(uploadError(created.status, await created.text().catch(() => '')));
  const url = loc.startsWith('http') ? loc : `${remoteConfig.url}${loc}`;
  let offset = 0;
  let tries = 0;
  while (offset < blob.size) {
    const part = blob.slice(offset, Math.min(offset + CHUNK, blob.size));
    try {
      const r = await xhr('PATCH', url, part, { ...tus, 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' }, (n) => onProgress?.(offset + n));
      offset = Number(r.getResponseHeader('Upload-Offset') ?? offset + part.size);
      tries = 0;
      onProgress?.(offset);
    } catch (e) {
      if (++tries > 5 || (e as Error & { fatal?: boolean }).fatal) throw e;
      await new Promise((ok) => setTimeout(ok, 2000 * tries));
      // Où en est le serveur après la coupure
      const h = await fetch(url, { method: 'HEAD', headers: tus }).catch(() => null);
      const at = Number(h?.headers.get('Upload-Offset'));
      if (Number.isFinite(at) && at >= 0) offset = at;
    }
  }
}

const CHUNK = 6 * 1024 * 1024;

function uploadError(status: number, body: string) {
  if (status === 413 || /too large|exceeded the maximum/i.test(body)) return 'Fichier trop lourd pour le stockage : ajoutez-le comme lien Google Drive';
  if (status === 401 || status === 403) return 'Envoi refusé : droits insuffisants ou session expirée';
  return `Envoi impossible (erreur ${status || 'réseau'})`;
}

/** Requête avec progression de l'envoi (fetch ne la donne pas) */
function xhr(method: string, url: string, body: Blob, headers: Record<string, string>, onProgress?: (loaded: number) => void): Promise<XMLHttpRequest> {
  return new Promise((resolve, reject) => {
    const r = new XMLHttpRequest();
    r.open(method, url);
    for (const [k, v] of Object.entries(headers)) r.setRequestHeader(k, v);
    let last = Date.now();
    // Connexion muette (plus aucun octet envoyé) depuis 2 minutes : on abandonne ce morceau
    const watch = setInterval(() => Date.now() - last > 120_000 && r.abort(), 5000);
    r.upload.onprogress = (e) => {
      last = Date.now();
      onProgress?.(e.loaded);
    };
    const end = () => clearInterval(watch);
    r.onload = () => {
      end();
      if (r.status >= 200 && r.status < 300) return resolve(r);
      const err = new Error(uploadError(r.status, r.responseText)) as Error & { fatal?: boolean };
      err.fatal = r.status === 413 || r.status === 401 || r.status === 403 || r.status === 400;
      reject(err);
    };
    r.onerror = () => (end(), reject(new Error('Connexion coupée pendant l’envoi')));
    r.onabort = () => (end(), reject(new Error('Connexion trop lente : envoi interrompu')));
    r.send(body);
  });
}
export async function getRemoteFile(id: string): Promise<Blob | undefined> {
  const { data } = await supabase().storage.from('files').download(id);
  return data ?? undefined;
}
