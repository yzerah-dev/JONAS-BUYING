// =============================================================================
// Jonas Pilot V2 — lanceur de l'API / du worker dans le conteneur
//
// Rôle unique : compléter DATABASE_URL avec le mot de passe lu dans le fichier
// secret DATABASE_PASSWORD_FILE (Docker secret), afin qu'aucun mot de passe ne
// figure dans les fichiers d'environnement, dans `docker inspect` ni dans le dépôt.
// Il charge ensuite le vrai point d'entrée (dist-api/server.mjs par défaut, ou
// PILOT_POINT_ENTREE, ex. dist-api/migrate.mjs) en conservant les arguments
// (ex. --worker).
//
//   node lancer.mjs            -> API (port 8080)
//   node lancer.mjs --worker   -> worker
// =============================================================================
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url));

function arreter(message) {
  console.error(`[lanceur] ${message}`);
  process.exit(78); // EX_CONFIG
}

const fichierMotDePasse = process.env.DATABASE_PASSWORD_FILE;
if (fichierMotDePasse) {
  if (!process.env.DATABASE_URL) arreter('DATABASE_PASSWORD_FILE défini mais DATABASE_URL absent');
  let motDePasse;
  try {
    motDePasse = readFileSync(fichierMotDePasse, 'utf8').replace(/[\r\n]+$/, '');
  } catch (e) {
    arreter(`lecture impossible du secret base de données (${fichierMotDePasse}) : ${e.code ?? e.message}`);
  }
  if (!motDePasse) arreter('le secret base de données est vide');
  let url;
  try {
    url = new URL(process.env.DATABASE_URL);
  } catch {
    arreter('DATABASE_URL invalide');
  }
  // encodeURIComponent : le setter WHATWG n'encode pas « % », d'où un encodage explicite
  if (!url.password) url.password = encodeURIComponent(motDePasse);
  process.env.DATABASE_URL = url.toString();
  delete process.env.DATABASE_PASSWORD_FILE;
}

const cible = path.resolve(ici, process.env.PILOT_POINT_ENTREE || 'dist-api/server.mjs');
if (!cible.startsWith(ici + path.sep)) arreter('PILOT_POINT_ENTREE doit rester dans /app');
if (!existsSync(cible)) arreter(`point d'entrée introuvable : ${path.relative(ici, cible)}`);

// Le module chargé se voit comme le script principal (détection « module principal » préservée)
process.argv[1] = cible;
await import(pathToFileURL(cible).href);
