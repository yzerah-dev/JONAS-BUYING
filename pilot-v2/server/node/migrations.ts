import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Migration } from '../db';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Migrations SQL lues sur disque (Node) */
export function loadMigrations(dir = path.resolve(here, '../../db/migrations')): Migration[] {
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort()
    .map((f) => ({ version: f.replace(/\.sql$/, ''), sql: fs.readFileSync(path.join(dir, f), 'utf8') }));
}
