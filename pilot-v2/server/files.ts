/**
 * Fichiers (DAM / GED) : contrôle du type réel (octets d'en-tête), taille, empreinte, déduplication,
 * stockage adressé par empreinte, mise en file d'attente de l'antivirus.
 */
import type { Db } from './db';
import { badRequest } from './core';
import { sha256Hex } from './security';

export interface FileStore {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
}

export class MemoryFileStore implements FileStore {
  private m = new Map<string, Uint8Array>();
  async put(key: string, data: Uint8Array) {
    this.m.set(key, data);
  }
  async get(key: string) {
    return this.m.get(key) ?? null;
  }
}

export const MAX_UPLOAD_BYTES = 250 * 1024 * 1024;

interface Kind {
  mime: string;
  ext: string[];
  test: (b: Uint8Array) => boolean;
  inline: boolean;
}
const starts = (b: Uint8Array, sig: number[], off = 0) => sig.every((x, i) => b[off + i] === x);
const ascii = (b: Uint8Array, s: string, off = 0) => starts(b, [...s].map((c) => c.charCodeAt(0)), off);

/** Types acceptés, reconnus par leur contenu (pas seulement par l'extension) */
const KINDS: Kind[] = [
  { mime: 'image/jpeg', ext: ['jpg', 'jpeg'], test: (b) => starts(b, [0xff, 0xd8, 0xff]), inline: true },
  { mime: 'image/png', ext: ['png'], test: (b) => starts(b, [0x89, 0x50, 0x4e, 0x47]), inline: true },
  { mime: 'image/webp', ext: ['webp'], test: (b) => ascii(b, 'RIFF') && ascii(b, 'WEBP', 8), inline: true },
  { mime: 'image/gif', ext: ['gif'], test: (b) => ascii(b, 'GIF8'), inline: true },
  { mime: 'image/tiff', ext: ['tif', 'tiff'], test: (b) => starts(b, [0x49, 0x49, 0x2a, 0]) || starts(b, [0x4d, 0x4d, 0, 0x2a]), inline: false },
  { mime: 'application/pdf', ext: ['pdf', 'ai'], test: (b) => ascii(b, '%PDF-'), inline: true },
  { mime: 'image/vnd.adobe.photoshop', ext: ['psd'], test: (b) => ascii(b, '8BPS'), inline: false },
  { mime: 'application/postscript', ext: ['eps', 'ai'], test: (b) => ascii(b, '%!PS'), inline: false },
  { mime: 'video/mp4', ext: ['mp4', 'm4v', 'mov'], test: (b) => ascii(b, 'ftyp', 4), inline: false },
  { mime: 'application/zip', ext: ['zip', 'docx', 'xlsx', 'pptx', 'glb'], test: (b) => starts(b, [0x50, 0x4b, 0x03, 0x04]) || starts(b, [0x50, 0x4b, 0x05, 0x06]), inline: false },
  { mime: 'model/gltf-binary', ext: ['glb'], test: (b) => ascii(b, 'glTF'), inline: false },
  { mime: 'application/vnd.ms-office', ext: ['doc', 'xls', 'ppt', 'msg'], test: (b) => starts(b, [0xd0, 0xcf, 0x11, 0xe0]), inline: false },
];
const TEXT_EXT = ['csv', 'txt'];

export interface Sniffed {
  mime: string;
  inline: boolean;
}

export function sniff(name: string, b: Uint8Array): Sniffed {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (/[\\/]|\.\./.test(name)) throw badRequest('Nom de fichier invalide.');
  if (['exe', 'bat', 'cmd', 'sh', 'js', 'mjs', 'html', 'htm', 'svg', 'php', 'jar', 'dll', 'scr', 'vbs', 'ps1', 'msi', 'app', 'dmg'].includes(ext))
    throw badRequest(`Type de fichier refusé (.${ext}) pour des raisons de sécurité.`);
  const k = KINDS.find((x) => x.test(b));
  if (k) {
    if (!k.ext.includes(ext) && !(k.mime === 'application/zip' && ext === 'zip')) {
      // Contenu et extension incohérents : on garde le type réel, jamais celui annoncé
      if (!(k.mime === 'application/pdf' && ext === 'ai')) throw badRequest(`Le contenu du fichier ne correspond pas à son extension (.${ext}).`);
    }
    if (k.mime === 'application/zip' && ext === 'docx') return { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', inline: false };
    if (k.mime === 'application/zip' && ext === 'xlsx') return { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', inline: false };
    return { mime: k.mime, inline: k.inline };
  }
  if (TEXT_EXT.includes(ext)) {
    // Texte : pas d'octet nul dans les premiers kilo-octets
    if (b.slice(0, 4096).includes(0)) throw badRequest('Fichier texte invalide.');
    return { mime: ext === 'csv' ? 'text/csv' : 'text/plain', inline: false };
  }
  throw badRequest(`Type de fichier non reconnu (.${ext || '?'}) : formats acceptés images, PDF, Illustrator, Photoshop, vidéo, bureautique, ZIP, CSV.`);
}

export interface StoredFile {
  id: string;
  sha256: string;
  mime: string;
  size_bytes: number;
  duplicate: boolean;
}

/** Enregistre un fichier (déduplication par empreinte : même contenu = même stockage) */
export async function storeFile(db: Db, store: FileStore, name: string, data: Uint8Array, userId: string | null, scanAvailable: boolean): Promise<StoredFile> {
  if (!data.length) throw badRequest('Fichier vide.');
  if (data.length > MAX_UPLOAD_BYTES) throw badRequest('Fichier trop volumineux (250 Mo maximum).');
  const s = sniff(name, data);
  const sha = await sha256Hex(data);
  const existing = (await db.query<{ id: string }>('select id from files where sha256 = $1 limit 1', [sha])).rows[0];
  const key = `sha256/${sha.slice(0, 2)}/${sha}`;
  if (!existing) await store.put(key, data);
  const row = (
    await db.query<{ id: string }>('insert into files (sha256, size_bytes, mime, original_name, storage_key, scan_status, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id', [
      sha,
      data.length,
      s.mime,
      name.slice(0, 255),
      key,
      scanAvailable ? 'en_attente' : 'non_analyse',
      userId,
    ])
  ).rows[0];
  if (scanAvailable) await db.query("insert into jobs (kind, payload) values ('antivirus', $1)", [JSON.stringify({ fileId: row.id })]);
  return { id: row.id, sha256: sha, mime: s.mime, size_bytes: data.length, duplicate: !!existing };
}

export const INLINE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']);
