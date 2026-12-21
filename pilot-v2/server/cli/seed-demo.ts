/**
 * Charge le jeu de démonstration FICTIF (dev uniquement). Refusé en beta et en production.
 * Usage : PILOT_ENV=dev DATABASE_URL=… FILES_DIR=… npm run db:seed-demo
 */
import fs from 'node:fs';
import path from 'node:path';
import { connect, FsFileStore, prepareDatabase } from '../node';
import { seedDemo } from '../seed/demo';

if (process.env.PILOT_ENV !== 'dev') {
  console.error('[pilot] jeu de démonstration réservé à l’environnement dev');
  process.exit(78);
}
const imagesDir = process.env.PILOT_EXEMPLES_DIR || path.resolve(process.cwd(), 'preview/exemples');
const { db, pool } = await connect();
try {
  await prepareDatabase(db);
  const res = await seedDemo(db, {
    env: 'dev',
    files: new FsFileStore(process.env.FILES_DIR || 'dev-fichiers'),
    loadImage: async (key) => {
      const f = path.join(imagesDir, `${key}.jpg`);
      return fs.existsSync(f) ? new Uint8Array(fs.readFileSync(f)) : null;
    },
  });
  console.log('[pilot] démonstration :', JSON.stringify(res));
} finally {
  await pool.end();
}
