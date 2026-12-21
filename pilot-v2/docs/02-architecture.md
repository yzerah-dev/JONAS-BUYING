# Architecture de Jonas Pilot V2

| | |
|---|---|
| Statut | V2 Beta, en développement. **Non déployée.** La V1 (jonas-buying.vercel.app) reste l'outil de production. |
| Date | 20/12/2026 |
| Dossier | `pilot-v2/` du dépôt JONAS-BUYING, branche `claude/pilot-v2-beta` |

## 1. Principes retenus

1. **La V1 n'est pas touchée.** La V2 vit dans un dossier séparé, sur une branche séparée, avec sa propre base. La bascule ne se fera qu'après votre validation explicite.
2. **Le serveur décide, l'écran affiche.** Chaque règle qui bloque, chaque droit et chaque masquage de prix est vérifié par l'API, et les règles critiques par la base elle-même (déclencheurs). L'écran ne fait qu'expliquer.
3. **Une base relationnelle.** La V1 range tout dans une table de documents JSON (`docs`). La V2 a 77 tables reliées par des clés étrangères, avec des contraintes (statuts autorisés, quantités, séparation des rôles sur les paiements).
4. **Rien n'est inventé.** Une valeur absente s'affiche « Manquant ». Une intégration non branchée s'affiche « Non connecté ». Un montant dans une devise sans taux validé n'est pas converti.
5. **Hébergement chez Jonas.** Serveur OVHcloud de Jonas France, comptes Google Workspace pour la connexion. Aucun service Microsoft.

## 2. Vue d'ensemble

```
Navigateur (React)                    Serveur OVH (Docker)
┌───────────────────────┐   HTTPS   ┌──────────────────────────────────────────────┐
│ Écrans V2 (src/)      │ ────────► │ Caddy : TLS, en-têtes de sécurité, fichiers   │
│ - cockpit, PIM, DAM,  │           │         statiques du front                    │
│   GED, design,        │           │   │ /api                                      │
│   commandes, portail  │           │   ▼                                           │
└───────────────────────┘           │ API Node 22 + Hono (server/)                  │
                                    │   droits RBAC + ABAC, masquage, journal       │
Comptes Google Workspace ◄──OIDC──► │   │                     │                     │
                                    │   ▼                     ▼                     │
                                    │ PostgreSQL 16      Fichiers (disque chiffré)  │
                                    │ (règles en base)   adressés par empreinte     │
                                    │   ▲                     ▲                     │
                                    │ Worker : antivirus ClamAV, tâches de fond     │
                                    │ Sauvegardes chiffrées hors serveur            │
                                    └──────────────────────────────────────────────┘
```

## 3. Choix techniques

| Couche | Choix | Pourquoi |
|---|---|---|
| Écrans | React 19, Vite, TypeScript, React Router | Même socle que la V1 : l'équipe et le code existant restent compatibles. |
| Icônes, police | lucide-react, Inter | Libres de droits, légères. |
| API | Hono 4 sur Node 22 | Standard Web (Request/Response) : le même code tourne sur le serveur, dans les tests et dans l'aperçu navigateur. |
| Validation des entrées | zod 4 | Toute donnée reçue est vérifiée avant usage. |
| Base | PostgreSQL 16 | Relationnel, contraintes, déclencheurs, recherche plein texte, éprouvé. |
| Base des tests et de l'aperçu | PGlite (PostgreSQL compilé en WebAssembly) | Les tests passent sur le vrai moteur PostgreSQL, sans serveur. |
| Fichiers | Disque du serveur, rangés par empreinte SHA-256 | Pas de doublon, intégrité vérifiable, aucun nom fourni par l'utilisateur sur le disque. |
| Antivirus | ClamAV (clamd), en tâche de fond | Un fichier n'est diffusé qu'une fois analysé. |
| Proxy | Caddy | Certificats TLS automatiques, configuration courte. |
| Déploiement | Docker Compose, une image identique de la beta à la production | Ce qui est validé en beta est exactement ce qui part en production. |

## 4. Organisation du code

```
pilot-v2/
├── shared/permissions.ts     rôles (23) et permissions (58) : source unique, utilisée par l'API et l'écran
├── shared/roles-v1.ts        rôles V1 recopiés à l'identique et leur traduction en droits V2
├── db/migrations/*.sql       schéma (001 à 007), appliqué dans l'ordre, chacun dans une transaction
├── db/reference/             classification V1 de référence (1 124 nœuds), importée telle quelle
├── server/
│   ├── app.ts                création de l'API, session, CSRF, gestion des erreurs
│   ├── core.ts               principal, droits, masquage des champs, périmètres (scopes)
│   ├── security.ts           mots de passe PBKDF2, TOTP, jetons, vérification des jetons Google
│   ├── workflow.ts           moteur de règles (tâches automatiques, échéances)
│   ├── classification.ts     import et contrôle de la classification V1
│   ├── files.ts              dépôt de fichiers : contrôle du type réel, empreinte, doublons
│   ├── routes/               auth, products, assets (DAM/GED), orders, design, portal, dashboard, misc
│   ├── seed/                 jeu de démonstration FICTIF (refusé en production)
│   ├── node.ts, server.ts    démarrage sur le serveur, worker antivirus
│   └── cli/                  migration de la base, chargement de la démonstration (dev)
├── migration/                reprise des données V1 vers V2 (lecture de la sauvegarde, rapport)
├── src/                      écrans
├── preview/                  aperçu navigateur (API + base dans l'onglet, données fictives)
├── tests/api/                tests de l'API sur PostgreSQL (PGlite)
├── tests/e2e/                tests des écrans (Playwright)
└── deploy/                   Docker, Caddy, sauvegardes, supervision, scripts OVH
```

## 5. Environnements

| Environnement | Où | Données | Connexion |
|---|---|---|---|
| Aperçu | Navigateur (artefact claude.ai) | Fictives, créées dans l'onglet, effacées à la fermeture | Choix d'un profil de démonstration |
| dev | Poste ou serveur de développement | Fictives (`npm run db:seed-demo`) | Profils de démonstration si `PILOT_DEMO_LOGIN=oui` |
| beta | Serveur OVH, sous-domaine dédié | Copie de la reprise V1, pour la recette | Google Workspace et mot de passe + code à 6 chiffres |
| prod | Serveur OVH | Réelles | Google Workspace et mot de passe + code à 6 chiffres. **La connexion de démonstration y est refusée par le code** (l'API ne démarre pas). |

## 6. Ce qui est volontairement hors de la V2 Beta

- Branchement de l'ERP TCI : accès et format à obtenir de l'éditeur.
- Google Drive, Gmail, Agenda, Sheets : prévus avec des autorisations minimales, non activés tant que vous ne l'avez pas validé.
- Assistant IA (lecture de documents) : attend une clé API stockée dans un fichier secret du serveur.
- Application mobile : les écrans sont utilisables sur téléphone, pas d'application installée.
