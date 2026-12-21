# Jonas Pilot V2 — LISEZMOI

Jonas Pilot V2 est la nouvelle plateforme achats, produits et supply de Jonas France. Ce dossier contient la **V2 Beta**, développée à côté de la V1.

- La V1 (racine du dépôt, Supabase + Vercel) reste en production et **n'est pas modifiée** par ce dossier.
- La V2 n'est déployée nulle part. Elle tourne en local, dans les tests, et dans un aperçu de démonstration qui s'exécute entièrement dans le navigateur.

## Ce que contient la V2 Beta

Les 9 blocs de la première validation (cahier des charges, section 52) :

| Écran | Route | Pour qui |
|---|---|---|
| Cockpit direction | `/` | Direction générale, direction achats, finance |
| Catalogue (PIM) et fiche article 360° | `/catalogue`, `/catalogue/:id` | Achats, produit, qualité, design (selon périmètre) |
| Médiathèque (DAM) | `/medias` | Équipes internes |
| Documents (GED) | `/documents` | Équipes internes (selon confidentialité) |
| Studio design et circuit BAT | `/design` | Designers, marketing, juridique, qualité |
| Portail fournisseur et transitaire (FR / EN / ZH) | `/portail` | Comptes externes |
| Commandes et suivi de production | `/commandes` | Achats, finance, qualité |
| Logistique (conteneurs) | `/logistique` | Logistique, transitaires |
| Navigation, recherche globale (Ctrl K), tâches, notifications | partout | Tous |

Les rôles sont ceux de la V1, à l'identique : Pilote, Direction, Acheteur, Designer, Validation pack, Finance, Logistique, Fournisseur, Transitaire. Chaque compte V1 garde le sien. Les autres rôles du cahier des charges (Marketing, Qualité, Juridique…) existent mais ne sont attribués à personne. Détail dans `04-securite-applicative.md`.

L'état exact de chaque fonction (fait, partiel, non fait) et le test qui la couvre sont dans `09-inventaire-fonctionnalites.md`.

## Prérequis

- Node.js 22 et npm.
- PostgreSQL 16 pour le mode serveur local. Les tests et l'aperçu n'en ont pas besoin : ils utilisent PGlite, un PostgreSQL compilé en WebAssembly.
- Chromium (Playwright) pour les parcours d'écran.

## Commandes

```bash
cd pilot-v2
npm ci

npm run typecheck          # contrôle des types (front, API, tests)
npm run test:api           # tests d'API sur une vraie base PostgreSQL (PGlite)
npm run build:preview      # construit l'aperçu autonome dans dist-preview/
npm run test:e2e -- --trace off   # parcours d'écran sur l'aperçu (lance le serveur lui-même)
npm run build              # construit le front (dist/) et l'API (dist-api/server.mjs)
```

### Lancer en local avec PostgreSQL

```bash
export DATABASE_URL=postgres://pilot:<mot de passe local>@127.0.0.1:5432/pilot_dev
export PILOT_ENV=dev PILOT_DEMO_LOGIN=oui FILES_DIR=./dev-fichiers
npm run db:migrate         # schéma, référentiels, classification V1 (idempotent)
npm run db:seed-demo       # données fictives de démonstration (refusé hors dev)
npm run dev:api            # API sur http://localhost:8080/api
npm run dev:web            # interface sur http://localhost:5173
```

- `PILOT_DEMO_LOGIN=oui` affiche les profils de démonstration sur l'écran de connexion. **Il n'agit qu'en `dev`** : en beta et en prod, il est ignoré.
- En beta et en prod, la connexion passe par Google Workspace (OpenID Connect) : `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET_FILE`, `GOOGLE_HOSTED_DOMAINS`.
- Aucun secret ne doit être écrit dans le dépôt. Les fichiers `deploy/env/*.env.example` ne contiennent que des valeurs `CHANGE_ME`.

## Données de démonstration

Toutes les données de l'aperçu et de `db:seed-demo` sont fictives et marquées comme telles :

- références `DEMO-…` ;
- drapeau `is_example` sur les médias et les documents ;
- bandeau « Aperçu » permanent dans l'interface ;
- visuels étiquetés « VISUEL D'EXEMPLE — Démonstration · non contractuel » ;
- taux de change d'exemple signalés dans les paramètres.

Aucune donnée réelle de la V1 n'est utilisée dans l'aperçu.

## Organisation du dossier

| Dossier | Contenu |
|---|---|
| `src/` | interface React (pages dans `src/pages/`) |
| `server/` | API Hono : routes, droits, calculs, flux de validation, worker antivirus |
| `shared/` | règles partagées front et API : permissions, calculs (une fonction par calcul) |
| `db/migrations/` | schéma PostgreSQL (7 migrations) |
| `db/reference/` | classification V1 de référence (1 124 nœuds, conservée à l'identique) |
| `migration/` | reprise des données V1 vers la V2 (répétition à blanc par défaut) |
| `preview/` | aperçu autonome : API et base dans le navigateur, visuels d'exemple |
| `tests/api/` | tests d'API (droits, circuits, liens, PIM, GED, antivirus, migration…) |
| `tests/e2e/` | parcours d'écran Playwright |
| `deploy/` | déploiement OVH : Docker Compose, Caddy, PostgreSQL, sauvegardes, supervision, durcissement |
| `docs/` | documentation (ci-dessous) |

## Documentation

| Fichier | Sujet |
|---|---|
| `01-audit-v1.md` | audit de la V1 : fonctions, règles, risques constatés |
| `02-architecture.md` | architecture V2, environnements dev / beta / prod, choix techniques |
| `03-modele-donnees.md` | modèle de données relationnel |
| `04-securite-applicative.md` | droits (rôles et périmètres), masquage des champs, sessions, journal |
| `05-deploiement.md` | déploiement sur le serveur OVH de Jonas |
| `06-sauvegarde-restauration.md` | sauvegardes chiffrées, restauration, exercices |
| `07-securite-exploitation.md` | durcissement du serveur, supervision, incidents |
| `08-rapport-migration-v1.md` | répétition de la reprise V1 → V2 : chiffres, anomalies, décisions à valider |
| `09-inventaire-fonctionnalites.md` | état de chaque fonction et test associé |
| `10-dependances.md` | bibliothèques utilisées et raison de chaque choix |
| `annexes/regles-metier-v1.md` | règles métier relevées dans le code V1 |
| `annexes/dimensionnement-ovh.md` | dimensionnement et coûts OVH (prix à vérifier avant engagement) |

## Ce qui n'est pas encore fait

Rien n'est déclaré terminé sans test automatique. Les manques connus sont listés dans `09-inventaire-fonctionnalites.md`, par exemple :

- création et modification des fournisseurs ;
- création de conteneurs et affectation des lignes ;
- saisie d'une nouvelle commande ;
- connecteurs Google Drive et Gmail ;
- assistant IA.

Le déploiement OVH est préparé et vérifié sur banc local, mais jamais exécuté sur le serveur. Les étapes et validations restantes sont dans `05-deploiement.md`.
