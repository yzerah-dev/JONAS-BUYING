// Stockage des fichiers (pack + dossier créa).
// Les contenus sont gardés dans IndexedDB du navigateur ; seules les métadonnées
// (nom, chemin, taille, version, auteur) vont dans l'état de l'application.
// À remplacer par un stockage serveur partagé (ex. Supabase Storage).
import { remoteEnabled } from '../data/remote';

const DB_NAME = 'jonas-buying-files';
const STORE = 'blobs';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Identifiant unique d'un fichier stocké, qui est aussi son chemin dans le stockage partagé.
 * Convention (règles d'accès de la base) :
 *   suppliers/<supplierId>/…  fichiers liés à un fournisseur (proformas, commandes, packs) : équipe + ce fournisseur
 *   forwarders/<transitaire>/… fichiers d'un transitaire (documents de ses conteneurs)     : équipe + ce transitaire
 *   internal/…                fichiers internes JONAS                                     : équipe seulement
 */
export const newFileId = (scope: string, name: string, i: number) => `${scope}/${name}-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`;
export const supplierScope = (supplierId: string) => `suppliers/${supplierId}`;
export const forwarderScope = (forwarder: string) =>
  `forwarders/${forwarder
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}`;

const localPut = (id: string, blob: Blob) => tx('readwrite', (s) => s.put(blob, id));
const localGet = (id: string) => tx<Blob | undefined>('readonly', (s) => s.get(id) as IDBRequest<Blob | undefined>);

// ---------------------------------------------------------------------------
// Envois en cours (barre de progression affichée en bas de l'écran)

export interface UploadState {
  id: string;
  name: string;
  loaded: number;
  total: number;
  status: 'sending' | 'done' | 'error';
  error?: string;
}
let uploads: UploadState[] = [];
const upListeners = new Set<(u: UploadState[]) => void>();
const emitUploads = () => upListeners.forEach((l) => l(uploads));
export function subscribeUploads(l: (u: UploadState[]) => void) {
  upListeners.add(l);
  l(uploads);
  return () => void upListeners.delete(l);
}
export const dismissUpload = (id: string) => {
  uploads = uploads.filter((u) => u.id !== id);
  emitUploads();
};
function trackUpload(u: UploadState) {
  uploads = [...uploads.filter((x) => x.id !== u.id), u];
  emitUploads();
  // Envoi terminé : la ligne disparaît après quelques secondes
  if (u.status === 'done') setTimeout(() => dismissUpload(u.id), 4000);
}

/** Délai maximal d'une opération (ex. base du navigateur bloquée par un autre onglet) */
const within = <T>(p: Promise<T>, ms: number, what: string) => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(what)), ms))]);

/** Au-delà, pas de copie dans le navigateur (quota et lenteur) : le fichier est seulement dans le stockage partagé */
const LOCAL_MAX = 25 * 1024 * 1024;

/** Enregistre un fichier : dans le navigateur, et dans le stockage partagé quand la base Supabase est configurée */
export async function putBlob(id: string, blob: Blob) {
  const remote = remoteEnabled();
  if (!remote || blob.size <= LOCAL_MAX) await within(localPut(id, blob), 8000, 'local').catch(() => undefined);
  if (!remote) return;
  const name = (blob as File).name || id.split('/').pop() || 'fichier';
  const u: UploadState = { id, name, loaded: 0, total: blob.size, status: 'sending' };
  trackUpload(u);
  try {
    await (await import('../data/supabaseSync')).putRemoteFile(id, blob, (loaded) => trackUpload({ ...u, loaded }));
    trackUpload({ ...u, loaded: blob.size, status: 'done' });
  } catch (e) {
    trackUpload({ ...u, status: 'error', error: (e as Error).message });
    throw e;
  }
}
/** Fichier lourd laissé dans Google Drive : seul le lien est enregistré (identifiant « drive:<id Drive> ») */
export const isDriveId = (id: string) => id.startsWith('drive:');
export const driveFileUrl = (id: string) => `https://drive.google.com/file/d/${encodeURIComponent(id.slice(6))}/view`;
/** Ouvre le fichier dans Google Drive s'il y est resté (à appeler depuis le clic, avant tout await) */
export function openIfDrive(id: string): boolean {
  if (!isDriveId(id)) return false;
  window.open(driveFileUrl(id), '_blank', 'noopener');
  return true;
}

/** Lit un fichier : copie du navigateur, sinon stockage partagé (rien pour un lien Google Drive) */
export async function getBlob(id: string): Promise<Blob | undefined> {
  if (isDriveId(id)) return undefined;
  const local = await localGet(id).catch(() => undefined);
  if (local || !remoteEnabled()) return local;
  const remote = await (await import('../data/supabaseSync')).getRemoteFile(id);
  if (remote) await localPut(id, remote).catch(() => undefined);
  return remote;
}
export const deleteBlob = (id: string) => tx('readwrite', (s) => s.delete(id));

/** Fichier choisi ou déposé, avec son chemin relatif dans le dossier */
export interface PickedFile {
  file: File;
  path: string;
}

/** Fichiers d'un <input type="file"> (webkitRelativePath pour un dossier) */
export function fromInput(list: FileList | null): PickedFile[] {
  return [...(list ?? [])].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
}

type Entry = { isFile: boolean; isDirectory: boolean; name: string; fullPath: string };
type FileEntry = Entry & { file: (ok: (f: File) => void, ko: (e: unknown) => void) => void };
type DirEntry = Entry & { createReader: () => { readEntries: (ok: (e: Entry[]) => void, ko: (e: unknown) => void) => void } };

async function walk(entry: Entry, out: PickedFile[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((ok, ko) => (entry as FileEntry).file(ok, ko));
    out.push({ file, path: entry.fullPath.replace(/^\//, '') });
  } else if (entry.isDirectory) {
    const reader = (entry as DirEntry).createReader();
    // readEntries rend les entrées par paquets : on lit jusqu'à épuisement
    for (;;) {
      const batch = await new Promise<Entry[]>((ok, ko) => reader.readEntries(ok, ko));
      if (!batch.length) break;
      for (const e of batch) await walk(e, out);
    }
  }
}

/** Fichiers et dossiers glissés-déposés (dossiers parcourus récursivement) */
export async function fromDrop(dt: DataTransfer): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  const entries = [...dt.items].map((i) => (i.kind === 'file' ? (i as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.() : null)).filter(Boolean) as Entry[];
  if (entries.length) {
    for (const e of entries) await walk(e, out);
    return out;
  }
  return fromInput(dt.files);
}

export function fsize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2).replace('.', ',')} Go`;
}

export const ext = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '');

/** Extensions qu'un Artifact claude.ai sait faire télécharger telles quelles */
const ARTIFACT_OK = new Set('gif png jpg jpeg webp mp4 webm txt json md docx pptx epub csv ttf html svg pdf xlsx zip fig'.split(' '));

type Downloads = { save: (r: { filename: string; data: Blob }) => Promise<unknown> };
type ClaudeWin = { claude?: { use?: (n: string) => Promise<unknown> } };

/**
 * Propose le fichier au téléchargement.
 * Dans un Artifact : capacité « downloads » (formats non admis, ex. .ai/.psd, emballés en .zip).
 * Ailleurs : téléchargement classique du navigateur.
 */
export async function saveBlob(blob: Blob, filename: string): Promise<'saved' | 'zipped' | 'declined' | 'unavailable'> {
  const host = (window as unknown as ClaudeWin).claude;
  if (host?.use) {
    const dl = (await host.use('downloads')) as Downloads | null;
    if (!dl) return 'unavailable';
    let data = blob;
    let name = filename;
    let zipped = false;
    if (!ARTIFACT_OK.has(ext(filename))) {
      data = await zipBlobs([{ path: filename, blob }]);
      name = `${filename.replace(/\.[^.]+$/, '')}.zip`;
      zipped = true;
    }
    try {
      await dl.save({ filename: name, data });
      return zipped ? 'zipped' : 'saved';
    } catch (e) {
      return (e as { code?: string })?.code === 'declined' ? 'declined' : 'unavailable';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'saved';
}

export async function zipBlobs(items: { path: string; blob: Blob }[]): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const it of items) zip.file(it.path, it.blob);
  return zip.generateAsync({ type: 'blob' });
}

/** Type réel d'un fichier enregistré sans type (« application/octet-stream ») : déduit de son extension */
export function fileMime(type: string, name: string): string {
  if (type && type !== 'application/octet-stream') return type;
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  const byExt: Record<string, string> = {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel',
    csv: 'text/csv',
  };
  return (ext && byExt[ext]) || type;
}
