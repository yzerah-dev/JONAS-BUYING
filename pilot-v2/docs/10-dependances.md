# Dépendances logicielles de Jonas Pilot V2

Relevé du 20/12/2026 (`package-lock.json` fait foi). `npm audit` : **0 vulnérabilité connue** à cette date.

Toutes les bibliothèques sont libres, sans redevance, et compatibles avec un usage commercial. Aucune n'envoie de données à un tiers.

## Utilisées par l'application

| Bibliothèque | Version | Licence | Rôle |
|---|---|---|---|
| react, react-dom | 19.3.1 | MIT | Écrans |
| react-router-dom | 7.18.8 | MIT | Navigation entre les écrans |
| lucide-react | 1.94.0 | ISC | Icônes |
| @fontsource-variable/inter | 5.3.2 | OFL-1.1 | Police Inter, servie par le serveur Jonas (aucun appel à Google Fonts) |
| hono | 4.13.27 | MIT | API |
| @hono/node-server | 2.1.13 | MIT | Serveur HTTP de l'API sur Node |
| pg | 8.23.1 | MIT | Connexion à PostgreSQL |
| zod | 4.6.7 | MIT | Contrôle des données reçues |

## Utilisées pour construire et tester

| Outil | Version | Licence | Rôle |
|---|---|---|---|
| typescript | 7.0.2 | Apache-2.0 | Vérification des types |
| vite, @vitejs/plugin-react | 8.4.4, 6.3.1 | MIT | Construction du front |
| esbuild | 0.28.2 | MIT | Construction de l'API |
| tsx | 4.23.16 | MIT | Exécution des scripts et des tests |
| @electric-sql/pglite | 0.6.3 | Apache-2.0 | PostgreSQL en WebAssembly : tests de l'API et aperçu navigateur |
| @playwright/test | 1.63.0 | Apache-2.0 | Tests des écrans |
| @types/* | — | MIT | Types TypeScript |

## Services d'infrastructure (images Docker)

| Service | Licence | Rôle |
|---|---|---|
| Node.js 22 (image distroless) | MIT | Exécution de l'API et du worker |
| PostgreSQL 16 | PostgreSQL (libre) | Base de données |
| Caddy 2 | Apache-2.0 | HTTPS, en-têtes de sécurité, fichiers statiques |
| ClamAV | GPL-2.0 (service séparé, non lié au code) | Antivirus des fichiers déposés |

## Services externes (aucun activé sans votre accord)

| Service | État dans la V2 Beta | Ce qu'il faut |
|---|---|---|
| Google Workspace (connexion) | Prêt, **non connecté** | Créer un identifiant OAuth dans la console Google Cloud de Jonas (portées `openid email profile`) |
| Google Drive, Gmail, Agenda, Sheets | Non activés | Votre décision, puis des portées minimales en lecture |
| API Anthropic (lecture de documents) | Non activée | Une clé API stockée dans un fichier secret du serveur |
| ERP TCI | Non branché | Accès et format d'échange à obtenir de l'éditeur |

## Mise à jour

- Vérifier chaque mois : `npm audit` et `npm outdated`.
- Mettre à jour en dev, passer les tests (`npm run test:api`, `npm run test:e2e`), recetter en beta, puis seulement passer en production.
