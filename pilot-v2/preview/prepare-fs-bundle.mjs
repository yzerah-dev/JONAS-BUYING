/**
 * Prépare le système de fichiers de PGlite pour l'aperçu publié : l'hébergement des aperçus ne sert pas
 * les fichiers « .data ». On le livre compressé (gzip) en base64 dans un fichier JSON, décodé au démarrage.
 * Lancé automatiquement par « npm run build:preview ».
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const dataFile = path.join(path.dirname(require.resolve('@electric-sql/pglite')), 'pglite.data');
const raw = fs.readFileSync(dataFile);
const gz = zlib.gzipSync(raw, { level: 9 });
fs.mkdirSync(path.join(here, 'generated'), { recursive: true });
fs.writeFileSync(path.join(here, 'generated', 'pglite-fs.json'), JSON.stringify({ format: 'gzip+base64', size: raw.length, data: gz.toString('base64') }));
console.log(`[aperçu] système de fichiers PGlite : ${raw.length} octets → ${gz.length} compressés`);
