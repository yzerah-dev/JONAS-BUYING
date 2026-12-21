/**
 * Aperçu de la V2 Beta dans le navigateur.
 *
 * L'API réelle (mêmes routes, mêmes droits, mêmes règles en base) tourne dans l'onglet,
 * sur une base PostgreSQL embarquée (PGlite) remplie du jeu de démonstration FICTIF.
 * Rien n'est envoyé à un serveur : fermer l'onglet efface tout.
 * Ce module n'est inclus que dans le build « preview » ; il n'existe pas dans le build serveur.
 */
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../server/app';
import { importClassificationV1, type ClassificationV1 } from '../server/classification';
import { migrate, pgliteDb, pgliteOptions, type Migration } from '../server/db';
import { MemoryFileStore } from '../server/files';
import { ensureRefData } from '../server/refdata';
import { seedDemo } from '../server/seed/demo';
import { loadFx } from '../server/settings';
import classification from '../db/reference/classification-v1.json';
import fsBundleUrl from './generated/pglite-fs.json?url';

const sqlFiles = import.meta.glob('../db/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const images = import.meta.glob('./exemples/*.jpg', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

/**
 * Taux de change FICTIFS, uniquement pour que les montants de l'aperçu soient lisibles.
 * Marqués « exemple » : l'écran Paramètres l'affiche ; ils ne seront jamais repris en beta ni en production.
 */
const EXAMPLE_FX = { USD: 0.92, CNY: 0.13, GBP: 1.17, HKD: 0.12 };

export async function startBrowserApi(onMsg: (msg: string) => void): Promise<(req: Request) => Promise<Response>> {
  onMsg('Création de la base de démonstration…');
  const pg = await PGlite.create({ ...pgliteOptions, fsBundle: await loadFsBundle() });
  const db = pgliteDb(pg as never);

  const migrations: Migration[] = Object.entries(sqlFiles)
    .map(([file, sql]) => ({ version: file.split('/').pop()!.replace(/\.sql$/, ''), sql }))
    .filter((m) => /^\d{3}_/.test(m.version));
  await migrate(db, migrations);
  await ensureRefData(db);

  onMsg('Import de la classification Jonas (référence V1)…');
  await importClassificationV1(db, classification as ClassificationV1);

  onMsg('Chargement des données fictives de démonstration…');
  const files = new MemoryFileStore();
  await seedDemo(db, {
    env: 'preview',
    files,
    loadImage: async (key) => {
      const url = images[`./exemples/${key}.jpg`];
      if (!url) return null;
      const res = await fetch(url);
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    },
  });

  const finance = (await db.query<{ id: string }>("select u.id from users u join user_roles r on r.user_id = u.id where u.is_demo and r.role_code = 'finance' limit 1")).rows[0];
  await db.query("insert into app_settings (key, value, updated_at, updated_by) values ('fx', $1, now(), $2) on conflict (key) do nothing", [
    JSON.stringify({ rates: EXAMPLE_FX, example: true }),
    finance?.id ?? null,
  ]);
  const fx = await loadFx(db, {});

  const app = createApp({ db, files, env: 'preview', demoLogin: true, publicUrl: location.origin, antivirus: false, fx });
  onMsg('Prêt');
  return async (req: Request) => app.fetch(req);
}

/** Système de fichiers de PGlite, livré compressé dans un JSON (voir prepare-fs-bundle.mjs) */
async function loadFsBundle(): Promise<Blob> {
  const res = await fetch(fsBundleUrl);
  if (!res.ok) throw new Error(`fichier de base introuvable (${res.status})`);
  const { data } = (await res.json()) as { data: string };
  const bin = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).blob();
}
