/**
 * Point d'entrée Node (OVH, Docker) : API HTTP (port 8080) ou worker (`--worker` : antivirus, tâches de fond).
 * Configuration par variables d'environnement ; les secrets sont lus dans des fichiers (Docker secrets), jamais en clair.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import pg from 'pg';
import { createApp, type PilotEnv } from './app';
import { DATE_OID, migrate, pgPoolDb, type Db } from './db';
import type { FileStore } from './files';
import { loadMigrations } from './node/migrations';
import { ensureRefData } from './refdata';
import { importClassificationV1, verifyClassification, type ClassificationV1 } from './classification';
import { loadFx } from './settings';

const here = path.dirname(fileURLToPath(import.meta.url));
const ENVS: PilotEnv[] = ['dev', 'beta', 'prod'];

function fail(msg: string): never {
  console.error(`[pilot] ${msg}`);
  process.exit(78);
}
const secret = (file?: string) => (file ? fs.readFileSync(file, 'utf8').trim() : '');

/** Dossier db/ : à côté du bundle (dist-api/../db) ou des sources (server/../db) */
export function dbDir(): string {
  if (process.env.PILOT_MIGRATIONS_DIR) return path.resolve(process.env.PILOT_MIGRATIONS_DIR, '..');
  for (const c of [path.resolve(here, '../db'), path.resolve(here, '../../db')]) if (fs.existsSync(path.join(c, 'migrations'))) return c;
  return fail('dossier db/migrations introuvable (PILOT_MIGRATIONS_DIR)');
}

/** Stockage des fichiers sur disque : écriture atomique, chemin dérivé de l'empreinte (aucun nom fourni par l'utilisateur) */
export class FsFileStore implements FileStore {
  constructor(private root: string) {}
  private resolve(key: string) {
    if (!/^sha256\/[0-9a-f]{2}\/[0-9a-f]{64}$/.test(key)) throw new Error('clé de stockage invalide');
    return path.join(this.root, key);
  }
  async put(key: string, data: Uint8Array) {
    const f = this.resolve(key);
    if (fs.existsSync(f)) return;
    await fsp.mkdir(path.dirname(f), { recursive: true, mode: 0o750 });
    const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, data, { mode: 0o640 });
    await fsp.rename(tmp, f);
  }
  async get(key: string) {
    try {
      return new Uint8Array(await fsp.readFile(this.resolve(key)));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
}

export async function connect(): Promise<{ db: Db; pool: pg.Pool }> {
  const url = process.env.DATABASE_URL || fail('DATABASE_URL manquant');
  pg.types.setTypeParser(DATE_OID, (v: string) => v);
  const pool = new pg.Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX || 10), idleTimeoutMillis: 30_000, application_name: 'pilot-v2' });
  pool.on('error', (e) => console.error('[pilot] base :', e.message));
  return { db: pgPoolDb(pool as never), pool };
}

/** Migrations + référentiels + classification V1 (vérifiée, jamais modifiée silencieusement) */
export async function prepareDatabase(db: Db): Promise<void> {
  const dir = dbDir();
  const applied = await migrate(db, loadMigrations(path.join(dir, 'migrations')));
  if (applied.length) console.log(`[pilot] migrations appliquées : ${applied.join(', ')}`);
  await ensureRefData(db);
  const ref = path.join(dir, 'reference', 'classification-v1.json');
  if (fs.existsSync(ref)) {
    const c = JSON.parse(fs.readFileSync(ref, 'utf8')) as ClassificationV1;
    const n = (await db.query<{ n: number }>('select count(*)::int n from classification_nodes')).rows[0].n;
    if (!n) console.log(`[pilot] classification V1 importée : ${(await importClassificationV1(db, c)).nodes} nœuds`);
    const check = await verifyClassification(db, c);
    if (!check.ok) console.warn('[pilot] ATTENTION : la classification en base diffère de la référence V1', JSON.stringify({ manquants: check.missing.length, codes: check.codeMismatch.length, parents: check.parentMismatch.length }));
  }
}

// ---------- Worker : antivirus ClamAV (protocole clamd INSTREAM) ----------
/** Fichier plus gros que la limite de clamd (StreamMaxLength) : inutile de réessayer, le fichier reste bloqué */
export class AntivirusLimitError extends Error {}

export function clamScan(host: string, port: number, data: Uint8Array, timeoutMs = 120_000): Promise<'sain' | 'infecte'> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host, port });
    let out = '';
    sock.setTimeout(timeoutMs, () => sock.destroy(new Error('délai antivirus dépassé')));
    sock.on('error', (e) => (/size limit exceeded/i.test(out) ? reject(new AntivirusLimitError(limitMessage(data))) : reject(e)));
    sock.on('data', (b) => (out += b.toString()));
    sock.on('end', () => {
      if (/size limit exceeded/i.test(out)) reject(new AntivirusLimitError(limitMessage(data)));
      else if (/: OK\0?\s*$/.test(out)) resolve('sain');
      else if (/FOUND\0?\s*$/.test(out)) resolve('infecte');
      else reject(new Error(`réponse antivirus inattendue : ${out.slice(0, 120)}`));
    });
    sock.on('connect', () => {
      sock.write('zINSTREAM\0');
      for (let i = 0; i < data.length; i += 64 * 1024) {
        const chunk = data.subarray(i, i + 64 * 1024);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(chunk.length);
        sock.write(len);
        sock.write(chunk);
      }
      sock.write(Buffer.alloc(4));
    });
  });
}
const limitMessage = (data: Uint8Array) =>
  `fichier de ${Math.round(data.length / 1048576)} Mo refusé par l'antivirus (limite StreamMaxLength de clamd) : fichier bloqué, à analyser manuellement`;

export interface AntivirusTarget {
  host: string;
  port: number;
}

/** Traite une tâche de fond en attente. Renvoie false s'il n'y en avait aucune. */
export async function runNextJob(db: Db, files: FileStore, av: AntivirusTarget | null): Promise<boolean> {
  const job = (
    await db.query<{ id: number; kind: string; payload: { fileId?: string }; attempts: number }>(
      `update jobs set status = 'en_cours', attempts = attempts + 1 where id = (
         select id from jobs where status = 'en_attente' and run_after <= now() order by id for update skip locked limit 1) returning id, kind, payload, attempts`,
    )
  ).rows[0];
  if (!job) return false;
  try {
    if (job.kind === 'antivirus') {
      if (!av) throw new Error('antivirus non configuré');
      const f = (await db.query<{ storage_key: string }>('select storage_key from files where id = $1', [job.payload.fileId])).rows[0];
      const data = f ? await files.get(f.storage_key) : null;
      if (!data) throw new Error('fichier introuvable sur le disque');
      const verdict = await clamScan(av.host, av.port, data);
      await db.query('update files set scan_status = $2 where id = $1', [job.payload.fileId, verdict]);
      if (verdict === 'infecte') console.warn(`[pilot] fichier infecté bloqué : ${job.payload.fileId}`);
    } else throw new Error(`type de tâche inconnu : ${job.kind}`);
    await db.query("update jobs set status = 'fait', finished_at = now(), last_error = null where id = $1", [job.id]);
  } catch (e) {
    const msg = (e as Error).message.slice(0, 500);
    if (e instanceof AntivirusLimitError) {
      // Pas de nouvel essai : le résultat serait identique. Le fichier reste « en_attente » donc non diffusé.
      await db.query("update jobs set status = 'echec', finished_at = now(), last_error = $2 where id = $1", [job.id, msg]);
      console.warn(`[pilot] ${msg} (${job.payload.fileId})`);
    } else {
      // Nouvel essai avec délai croissant, abandon après 5 tentatives (visible dans l'administration)
      await db.query("update jobs set status = case when attempts >= 5 then 'echec' else 'en_attente' end, run_after = now() + (attempts * attempts || ' minutes')::interval, last_error = $2 where id = $1", [job.id, msg]);
    }
  }
  return true;
}

async function runWorker(db: Db, files: FileStore) {
  const host = process.env.CLAMAV_HOST;
  const port = Number(process.env.CLAMAV_PORT || 3310);
  console.log(`[pilot] worker démarré (antivirus : ${host ? `${host}:${port}` : 'non configuré'})`);
  let stop = false;
  process.on('SIGTERM', () => (stop = true));
  while (!stop) {
    if (!(await runNextJob(db, files, host ? { host, port } : null))) await new Promise((r) => setTimeout(r, 3000));
  }
}

export async function main() {
  const env = (process.env.PILOT_ENV || '') as PilotEnv;
  if (!ENVS.includes(env)) fail('PILOT_ENV doit valoir dev, beta ou prod');
  const filesDir = process.env.FILES_DIR || fail('FILES_DIR manquant');
  const { db } = await connect();
  const files = new FsFileStore(filesDir);
  if (process.argv.includes('--worker')) return runWorker(db, files);

  await prepareDatabase(db);
  const fx = await loadFx(db, {});
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = secret(process.env.GOOGLE_CLIENT_SECRET_FILE);
  const google = clientId && clientSecret && !clientId.startsWith('CHANGE_ME') ? { clientId, clientSecret, hostedDomains: (process.env.GOOGLE_HOSTED_DOMAINS || '').split(',').map((x) => x.trim()).filter(Boolean) } : undefined;
  const demoLogin = env === 'dev' && process.env.PILOT_DEMO_LOGIN === 'oui';
  const app = createApp({ db, files, env, demoLogin, publicUrl: process.env.PUBLIC_URL || fail('PUBLIC_URL manquant'), google, antivirus: !!process.env.CLAMAV_HOST, fx });
  const port = Number(process.env.PORT || 8080);
  serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, () => console.log(`[pilot] API ${env} prête sur le port ${port} (Google : ${google ? 'configuré' : 'non connecté'}, taux de change : ${Object.keys(fx).join(', ') || 'aucun'})`));
}
