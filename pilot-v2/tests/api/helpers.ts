import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, pgliteDb, pgliteOptions, type Db } from '../../server/db';
import { loadMigrations } from '../../server/node/migrations';
import { ensureRefData } from '../../server/refdata';
import type { ClassificationV1 } from '../../server/classification';

const here = path.dirname(fileURLToPath(import.meta.url));
export const classificationV1 = (): ClassificationV1 => JSON.parse(fs.readFileSync(path.resolve(here, '../../db/reference/classification-v1.json'), 'utf8'));

export async function freshDb(): Promise<Db> {
  const pg = new PGlite(pgliteOptions);
  const db = pgliteDb(pg as never);
  await migrate(db, loadMigrations());
  await ensureRefData(db);
  return db;
}

// ---------- Application de démonstration complète pour les tests d'API ----------
import { createApp, type Deps } from '../../server/app';
import { importClassificationV1 } from '../../server/classification';
import { MemoryFileStore } from '../../server/files';
import { seedDemo } from '../../server/seed/demo';

/** JPEG minimal valide (1 x 1 pixel) : remplace les visuels d'exemple dans les tests */
export const TINY_JPEG = Uint8Array.from(
  Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
    'base64',
  ),
);

export interface Res<T = any> {
  status: number;
  body: T;
}
export interface Client {
  userId: string;
  token: string;
  get<T = any>(path: string): Promise<Res<T>>;
  post<T = any>(path: string, body?: unknown, headers?: Record<string, string>): Promise<Res<T>>;
  patch<T = any>(path: string, body?: unknown): Promise<Res<T>>;
  put<T = any>(path: string, body?: unknown): Promise<Res<T>>;
  del<T = any>(path: string): Promise<Res<T>>;
  form<T = any>(path: string, form: FormData): Promise<Res<T>>;
}

export async function demoEnv(over: Partial<Deps> = {}) {
  const db = await freshDb();
  await importClassificationV1(db, classificationV1());
  const files = new MemoryFileStore();
  await seedDemo(db, { env: 'test', files, loadImage: async () => TINY_JPEG });
  const app = createApp({ db, files, env: 'test', demoLogin: true, publicUrl: 'http://localhost', antivirus: false, fx: { USD: 0.92 }, ...over });
  const call = async (method: string, path: string, token: string | null, body?: unknown, headers: Record<string, string> = {}) => {
    const init: RequestInit = { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(method !== 'GET' ? { 'x-pilot': '1' } : {}), ...headers } };
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) {
      init.body = JSON.stringify(body);
      (init.headers as Record<string, string>)['content-type'] = 'application/json';
    }
    const r = await app.request(`/api${path}`, init);
    const text = await r.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* corps non JSON (fichier) */
    }
    return { status: r.status, body: parsed as any };
  };
  const anon = { get: (p: string) => call('GET', p, null), post: (p: string, b?: unknown, h?: Record<string, string>) => call('POST', p, null, b, h) };
  /** Ouvre une session de démonstration pour l'utilisateur dont l'e-mail commence par `prefix` (ex. « claire. ») */
  const login = async (prefix: string): Promise<Client> => {
    const u = (await db.query<{ id: string }>('select id from users where email like $1', [`${prefix}%`])).rows[0];
    if (!u) throw new Error(`Utilisateur de démo introuvable : ${prefix}`);
    const r = await call('POST', '/auth/demo', null, { userId: u.id });
    if (r.status !== 200) throw new Error(`Connexion démo refusée : ${JSON.stringify(r.body)}`);
    const token = r.body.token as string;
    return {
      userId: u.id,
      token,
      get: (p) => call('GET', p, token),
      post: (p, b, h) => call('POST', p, token, b, h),
      patch: (p, b) => call('PATCH', p, token, b),
      put: (p, b) => call('PUT', p, token, b),
      del: (p) => call('DELETE', p, token),
      form: (p, f) => call('POST', p, token, f),
    };
  };
  const idOf = async (table: string, col: string, value: string) => (await db.query<{ id: string }>(`select id from ${table} where ${col} = $1`, [value])).rows[0]?.id as string;
  return { db, app, files, anon, login, idOf, call };
}
