# Audit technique et fonctionnel de Pilot V1 (application « JONAS BUYING »)

| | |
|---|---|
| Date de l'audit | 20/12/2026 |
| Objet | Préparer la refonte Pilot V2 sans toucher à la V1 |
| Méthode | Lecture du code uniquement : `src/`, `api/`, `supabase/`, `docs/`, `tests/`, `scripts/`, fichiers de configuration. Aucun accès à la base de production, au réseau ni à Vercel. Aucun fichier de la V1 n'a été modifié. |
| Branche lue | `claude/pilot-v2-beta` (331 commits). La production, selon `supabase/README.md`, est déployée depuis une autre branche. |
| Règle de citation | Les références `fichier:ligne` renvoient à l'état du dépôt au 20/12/2026. Quand une information n'a pas pu être vérifiée dans le code, elle est signalée par **[incertain]**. |
| Annexe | [annexes/regles-metier-v1.md](annexes/regles-metier-v1.md) : la liste numérotée des règles métier à conserver. |

---

## 0. Synthèse en 12 points

1. **Une application monopage avec un seul gros état.** La V1 est une SPA React 19, Vite et TypeScript. Tout l'état métier (produits, commandes, conteneurs, utilisateurs, paramètres, journal) vit dans **un seul objet `State` côté navigateur** (`src/data/store.ts`, 5 746 lignes, 175 types d'actions). Les écrans dispatchent des actions. `isAllowed()` vérifie les droits et les règles, puis le réducteur applique l'action.
2. **Une base de documents jsonb.** Les données sont stockées dans Supabase, dans **une table unique `docs(collection, id, data jsonb)`** à laquelle s'ajoute une table `members`. Il n'y a ni clé étrangère, ni contrainte métier en colonnes, ni historique. Le navigateur charge **toute** la base au démarrage, puis se synchronise par différentiel, fusion à trois et temps réel.
3. **Des règles métier surtout côté client.** Elles sont codées dans `isAllowed`, `store.ts:726-1430`. Le serveur n'en contrôle qu'une partie, au moyen de **déclencheurs PL/pgSQL sur le jsonb** (migrations 0003 à 0013) : verrou des commandes signées, contrôles de signature, prix réservés à la Finance, garde-fous fournisseur et droits sensibles. Tout le reste, à savoir le booking, le circuit pack, les dates de chargement, la classification, les quantités affectées et les calculs, n'est vérifié **qu'à l'écran**.
4. **État de la base de production : vérifié le 20/12/2026.** Plusieurs messages de commit disaient « migration non appliquée » (0007, 0008, 0009, 0011) au moment de leur écriture. Contrôle fait depuis : les migrations 0007 à 0013 sont bien enregistrées comme appliquées en production (journal des migrations Supabase), et les fonctions de 0013 ont été comparées à la base de test (identiques). Les commentaires de 0010 et 0013 signalaient des parties de 0005 absentes : **à recontrôler fonction par fonction avant la migration V2** (le script de migration V2 lit la sauvegarde, pas la base vivante).
5. **La classification repose sur deux référentiels non reliés.**
   - (A) L'arborescence des Paramètres : `settings.classTree`, `classCodes` et `classLeaves`. Elle est importée d'Excel au format TCI et utilisée par les fiches produit.
   - (B) La matrice de référencement `MATRIX_ARBO` : 845 sous-sous-familles, 15 rayons codés de 2501 à 2515, figée dans le code.
   - Les fiches portent des **libellés texte**, pas des codes ni des identifiants. Le lien avec l'arbre se fait par égalité exacte de libellé. Voir la section 7, qui détaille le format exact à préserver.
6. **L'ERP TCI n'est pas branché.**
   - Les échanges se font par fichiers : import Excel/CSV et PDF, export « Import GT ERP ».
   - Le stock affiché est un stock local, incrémenté à la réception.
   - Un connecteur MCP « Stock jonas » n'est utilisé que dans un artifact claude.ai (`src/lib/erp.ts:1-2`).
7. **Les intégrations actives** sont les suivantes :
   - Claude (9 fonctions `api/`) ;
   - OpenAI `gpt-image-1` et Photoroom (visuels) ;
   - Resend ou Gmail (envoi de mails) ;
   - Google Drive en lecture seule (recherche de documents) ;
   - Supabase Auth, Storage et Realtime.
8. **Les tests** comprennent 125 fichiers Playwright e2e et 329 tests, qui tournent **en mode démo (localStorage)**. Il n'y a **aucun test unitaire** et **aucun test SQL ou RLS**. Les règles serveur, déclencheurs compris, ne sont donc testées nulle part dans le dépôt.
9. **Points de dette marquants :**
   - `src/index.css` fait 19 138 lignes et `store.ts` 5 746 lignes ;
   - la fiche produit compte 13 onglets ;
   - l'écran ProformaDetail fait 1 686 lignes ;
   - `confirmBooking` **invente des valeurs** (n° booking, compagnie « MSC », n° conteneur, plomb) quand elles manquent (`store.ts:3625-3629`).
10. **Sécurité :**
    - `scripts/members.json` est **suivi par git** et contient des e-mails réels de collaborateurs (non recopiés ici) ;
    - l'URL du projet Supabase et la clé publique sont écrites en dur, en repli, dans `api/_membre.ts`, `api/envoi-mail.ts` et `scripts/seed-supabase.ts` ;
    - le **transitaire peut lire tous les produits**, avec leurs prix d'achat, d'après la politique `docs_read` de 0013 ;
    - il peut aussi **écrire** ses conteneurs et ses proformas sans garde-fou par champ côté serveur.
11. **Écarts entre l'écran et le serveur.** La Direction peut enregistrer un paiement à l'écran (`proforma.sign`), alors que le serveur exige `finance.pay` (0009). Toute l'équipe peut écrire les paramètres et la classification côté serveur, alors que l'écran les réserve à Pilote, Direction et Acheteur.
12. **Ce qu'il faut réutiliser :**
    - la matrice des droits ;
    - les calculs métier : arrondi au colis, CBM, coût de revient, échéancier, contrôles de signature, reliquats, codes EAN et réf. ;
    - les données de classification et l'import d'arborescence ;
    - les règles PPWR et conformité ;
    - les parseurs d'import ;
    - les prompts IA (schémas zod) ;
    - les dictionnaires FR, EN et ZH ;
    - les scénarios e2e, qui servent de spécification.

    **Ce qu'il faut refondre :** le stockage (passage au relationnel), l'exécution des règles (côté serveur), la synchronisation, le journal d'audit, l'intégration ERP et l'hébergement.

---

## 1. Architecture actuelle

### 1.1 Vue d'ensemble

```
 Navigateur (SPA React 19 / Vite / TS, HashRouter)
 ├─ StoreProvider ── State unique (store.ts) ── isAllowed() → applyTrusted() → journal
 │     ├─ mode démo : localStorage « jonas-buying-state-v19 » + seed.ts
 │     └─ mode partagé : supabaseSync.ts
 │            ├─ loadDocs (tout, pages de 1000) / docs_light (équipe sans Finance)
 │            ├─ pushDocs (diffState → merge3 → upsert 500 / save_docs 100)
 │            ├─ Realtime postgres_changes sur docs  |  pollLight 30 s (sans Finance)
 │            └─ Storage bucket privé « files » (TUS, morceaux de 6 Mo)
 ├─ Google Identity Services : Gmail (gmail.send) et Drive (drive.readonly), côté navigateur
 └─ fetch /api/* (Vercel) avec jeton Supabase
          ├─ _membre.ts : vérifie le jeton et le membre actif
          ├─ Claude (SDK Anthropic) : 9 fonctions
          ├─ OpenAI images, Photoroom
          └─ Resend (envoi-mail)
 Supabase
   ├─ Postgres : docs + members, RLS, déclencheurs 0001-0013
   ├─ Auth : lien magique PKCE puis mot de passe ; SMTP Google Workspace
   ├─ Edge Functions : acces-equipe, acces-fournisseur
   └─ Storage : bucket « files »
 Vercel : build « npm run build:shared » (vite build --mode supabase), sortie dist/
```

### 1.2 Front

- **Pile technique :**
  - React 19, Vite 8, TypeScript ~7 ;
  - react-router-dom 7 en **HashRouter**, ou en MemoryRouter si `VITE_ARTIFACT` est défini (mode artifact claude.ai) ;
  - écrans chargés en lazy (`src/App.tsx:12-45`).
- **Dépendances clés** (`package.json`) :
  - `@supabase/supabase-js`, `@anthropic-ai/sdk` (côté api) ;
  - `pdf-lib` et `pdfjs-dist` ;
  - `xlsx` (sheetjs 0.20.3, tarball CDN), `jszip`, `cfb` ;
  - `zod` 4 ;
  - `d3-geo` et `world-atlas` (globe du cockpit).
- **Organisation :**
  - `src/pages` : 21 écrans équipe ;
  - `src/portal` : portail fournisseur ;
  - `src/forwarder` : portail transitaire ;
  - `src/components` : 92 composants, plus le sous-dossier `cockpit` ;
  - `src/lib` : 68 modules métier, d'import et de messagerie ;
  - `src/data` : état, types, droits, synchronisation ;
  - `src/i18n` : FR, EN, ZH.
- **Tâches de fond** montées dans `Layout` : AutoFrench (textes FR), AutoVisuals, AutoColorways, MailOutbox (file d'envoi) et Assistant. Elles tournent **dans le navigateur de l'utilisateur connecté**, ce qui pose deux problèmes : aucun traitement n'a lieu quand personne n'est connecté, et deux navigateurs ouverts peuvent faire le même traitement en double **[incertain : non testé]**.
- **CSS :** un seul fichier `src/index.css` de 19 138 lignes, sans design system formalisé.

### 1.3 Stockage

| Élément | Détail | Source |
|---|---|---|
| Table `docs` | `collection` (CHECK : suppliers, brands, products, proformas, containers, users, settings, journal, puis `private` ajoutée en 0009), `id`, `data jsonb`, `updated_at`, `updated_by`. Colonnes générées `supplier_id` et `forwarder`. | `supabase/migrations/0001_jonas_buying.sql`, 0009 |
| Rangements particuliers | Les **offres de prix** sont rangées dans `products` (id `Q-…`, `kind: 'quotation'`). Les **paniers fournisseurs** sont rangés dans `users` (id `CART-<fournisseur>`, `kind: 'cart'`). Les **paramètres** forment un document unique. | `src/data/remote.ts` |
| Collection `private` | Ids `products:<REF>` et `containers:<ID>`. Pour un produit : `customs`, `priceGrid`, `aiResearch`. Pour un conteneur : `client`, `clientRef`, `label`, `fob`. | 0009, `src/data/remote.ts` (PRIVATE_KEYS) |
| Table `members` | Lien entre l'utilisateur Auth, l'`app_user_id`, le rôle, le fournisseur et le transitaire. CHECK sur les rôles. | 0001 |
| Fichiers | Bucket privé `files` : `suppliers/<id>/…`, `forwarders/<slug>/…`, `internal/…`. Accès par périmètre (`can_access_file`). | 0001, 0002 |
| Mode démo | localStorage, clé `jonas-buying-state-v19` (`store.ts:125`), données `seed.ts` (848 lignes). | |

**Limites :**
- pas d'intégrité référentielle : un produit peut pointer vers un fournisseur supprimé, une ligne de proforma vers un produit inexistant ;
- pas d'index métier ;
- pas d'historique des versions de données ;
- identifiants générés côté client (`nextProformaId`, `nextContainerId`, `freeProductId`), d'où un risque de collision en multi-utilisateur, atténué mais non éliminé par `takenProformaIds`.

### 1.4 Synchronisation (`src/data/supabaseSync.ts`, `StoreProvider.tsx`, `syncMerge.ts`, `remote.ts`)

- **Chargement initial :** tous les documents visibles par l'utilisateur, par pages de 1 000. L'audit utilisateur du 18/12/2026 mesure une première ouverture de **9 à 17 s** (`docs/MODIFICATIONS_JONAS_BUYING.md`).
- **Écriture :**
  - `diffState` calcule les documents modifiés ;
  - `mergeForSend` relit la version serveur et applique une fusion à trois champ par champ (`syncMerge.merge3`) ;
  - upsert par lots de 500 ;
  - le journal est écrit en insert simple, les doublons 23505 étant ignorés.
- **Équipe sans `finance.view` :** RPC `docs_light`, `save_docs` (lots de 100) et `delete_docs`, plus un sondage toutes les 30 s (`pollLight`) au lieu du temps réel. Les prix sont retirés ou restaurés côté serveur (0013).
- **Temps réel :** abonnement Supabase Realtime `postgres_changes` sur `docs`.
- **Limites :**
  - le volume chargé croît avec l'historique ;
  - la fusion champ par champ peut produire des états métier incohérents, sans contrôle global côté serveur ;
  - le journal local est plafonné à 3 000 entrées (`store.ts:4325`).

### 1.5 Fonctions serveur

**Edge Functions Supabase**

| Fonction | Rôle | Règles |
|---|---|---|
| `acces-equipe` (128 l.) | Crée un compte, change un mot de passe, active ou désactive, change un rôle. | CORS limité au domaine Vercel de production, aux aperçus `jonas-buying-*` et à localhost. Appel réservé à Pilote et Direction (rôle effectif, accès temporaire compris). La Direction ne crée pas de Pilote et ne touche pas à un compte Pilote. Personne ne modifie son propre compte. Mot de passe de 10 à 72 caractères. Domaine de démo `@jonas.example` refusé. |
| `acces-fournisseur` (83 l.) | Crée l'accès d'un fournisseur. | Pilote ou Direction (rôle de base, sans accès temporaire). Identifiant sans « @ » transformé en `<identifiant>@portail.jonas-france.com`. Le fournisseur doit exister. `app_user_id` = `sup-…`. |

**Fonctions Vercel `api/`.** Toutes passent par `api/_membre.ts`, qui vérifie le jeton Supabase et l'existence d'un membre actif. Le transitaire est toujours refusé. Le fournisseur n'est admis que pour `lire-proforma` et `traduire`.

| Fonction | Fournisseur IA ou service | Usage |
|---|---|---|
| `avis-etiquetage` | Claude (`claude-opus-5-5`, sorties zod) | Avis sur l'étiquetage légal |
| `conformite-ia` | Claude | Analyse de conformité |
| `conseil-marketing` | Claude | Conseils marketing produit |
| `controle-pack` | Claude | Contrôle du fichier pack (sert à la validation « légale ») |
| `lire-bl` | Claude | Lecture d'un BL (PDF) |
| `lire-proforma` | Claude | Lecture d'une PI (PDF ou image) |
| `recherche-ia` | Claude | Recherche produit, douane, **proposition de classification parmi les valeurs existantes** |
| `textes-fr` | Claude | Textes FR (désignations, descriptions) |
| `traduire` | Claude | Traduction FR, EN, ZH (portail, discussions) |
| `coloris` | OpenAI `gpt-image-1` (images/edits) | Images des coloris (3 essais maximum, `store.ts:4329`) |
| `visuels` | OpenAI et Photoroom | Visuels produit (fond blanc, ambiance, mockup) |
| `envoi-mail` | Resend | Mails fournisseurs. Destinataires lus sur la fiche fournisseur en base, pas fournis par le client. |

Les durées maximales d'exécution sont réglées dans `vercel.json`.

### 1.6 Hébergement, build, CI

- **Vercel :** `vercel.json` lance `npm run build:shared` et publie `dist`. La production se trouve sur le domaine Vercel indiqué dans `supabase/README.md`. **Aucune infrastructure OVHcloud n'existe dans le dépôt.**
- **Supabase** (projet hébergé) : Auth (lien magique PKCE puis mot de passe, SMTP Google Workspace), Postgres, Storage, Realtime, Edge Functions. Le README indique « Base de production vierge depuis le 25/11/2026 ».
- **CI** (`.github/workflows/ci.yml`) : oxlint, `tsc -b`, build, puis Playwright sur Chromium.

### 1.7 Limites de l'architecture au regard de l'ambition V2

| Limite V1 | Conséquence | Orientation V2 |
|---|---|---|
| État complet chargé dans le navigateur | Démarrage lent, volume plafonné, données exposées en masse au client | API paginée, chargement à la demande |
| Règles dans `isAllowed`, côté client | Contournables par appel direct à l'API Supabase pour tout ce qui n'a pas de déclencheur | Règles exécutées côté serveur (commandes métier), un seul code partagé |
| Table jsonb unique | Pas de clés étrangères, de contraintes, de requêtes analytiques ni de recherche efficace | Schéma relationnel (Postgres) avec jsonb seulement pour les attributs variables |
| Journal client plafonné à 3 000 entrées, sans signature serveur | Pas de piste d'audit opposable | Journal d'événements serveur, immuable |
| Identifiants générés côté client | Risque de collision | Séquences serveur |
| Paramètres en un seul document global | Conflits d'écriture, pas de droits fins | Tables de référentiels (classification, listes, devises…) |
| Tâches IA et mails dans le navigateur | Pas de traitement quand personne n'est connecté, doublons possibles | File de tâches serveur |
| ERP TCI par fichiers | Doubles saisies, stock non fiable | Connecteur ERP (lecture stock et articles, puis écriture) |
| Vercel et Supabase SaaS | Ne répond pas à l'exigence d'hébergement OVHcloud et de maîtrise de l'infrastructure | Déploiement conteneurisé sur OVHcloud |

---

## 2. Inventaire des écrans

### 2.1 Application équipe (sous `Layout`, `src/components/Layout.tsx`)

Le menu principal comprend : Tableau de bord, Proformas, Offres de prix, Développement (`/design`), Conteneurs, Booking, Performance. Le sous-menu « Plus » comprend : Total – Produits, Listes produit, Marques, Fournisseurs, Factures & Finance. Viennent ensuite Rechercher (Ctrl K), Journal et Paramètres. L'accès aux modules est filtré par `ROLE_DEFS[role].modules`. `/offres` est caché aux rôles sans prix.

| Route | Fichier (lignes) | Rôles d'usage | Fonctionnalités clés |
|---|---|---|---|
| `/` | `components/Landing.tsx` | Tous | Redirection selon le rôle. Sur mobile (≤ 700 px), signataire ou valideur → `/mobile`. Direction et Pilote → `/tableau-de-bord`. Autres → `/proformas` ou `/performance`. Validateur → `/validation`. Fournisseur → `/portail`. Transitaire → `/transitaire`. |
| `/tableau-de-bord` | `pages/Dashboard.tsx` (120) | Direction, Pilote | Chiffres clés ; chaque chiffre ouvre la liste exacte qui le compose (`lib/dashboard.ts`). Montants par devise, jamais convertis. |
| `/performance` | `pages/Home.tsx` (505) | Tous les rôles équipe | Cockpit : une phrase de synthèse, des compteurs, un onglet par métier, un globe des flux (`components/cockpit/Globe.tsx`) et les chargements mensuels. |
| `/proformas` | `pages/Proformas.tsx` (869) | Acheteur, Direction, Finance, Logistique | Liste par statut et par semaine d'expédition, déplacement de semaine, colonnes n° PI, n° commande fournisseur et n° commande TCI, création (`NewProforma`), imports. |
| `/proformas/:id` | `pages/ProformaDetail.tsx` (1 686) | Idem | Onglets produits, détails, documents, logistique, historique. Versions de PI (`ProformaVersions`, 646 l.). Contrôles et signature, revue de prix, avenants et demandes de modification, expédition partielle, échéances acompte et solde avec preuves de virement, booking, ETD, bon de commande PDF (CGA en annexe, tampon société). |
| `/produits` | `pages/Products.tsx` (456) | Acheteur, Designer, Validateur, Logistique | Catalogue (« Total – Produits »), filtres, édition en masse, import de fiches (`ProductSheetImport`), photos. |
| `/produits/:id` | `pages/ProductDetail.tsx` (910) | Idem | **13 onglets** : info, referencement (matrice 277 champs), conformite (`ComplianceTab` 1 135 l., `PpwrTab` 687 l.), overview, design, marketing, discussion (chat traduit avec le fournisseur), dev, commandes, production, logistique, stock (« Stock à connecter à l'ERP TCI », l. 867), docs. |
| `/listes` | `pages/ProductListsPage.tsx` (236) | Pilote, Direction, Acheteur (édition) | Listes déroulantes de la fiche : valeurs, nombre d'usages, renommer ou fusionner, ajouter, retirer. Arborescence (`ClassTreeBox`). |
| `/design` (et `/developpement` → `/design`) | `pages/Design.tsx` (1 474) | Designer, Acheteur, Direction, Validateur | Développement produit (étapes `DEV_STAGES`), planning des packs par designer et par semaine (glisser-déposer), retards, fichiers pack (`PackFiles` 621 l.), die cuts, display, circuit de validation. |
| `/conteneurs` | `pages/Containers.tsx` (624) | Logistique, Acheteur, Direction | Plans de chargement, affectations, remplissage, dates de chargement, documents (BL, facture, packing list, télex), n° conteneur, plomb, ETA, douane, livraison, réception, fusion, doublons. |
| `/booking` | `pages/Booking.tsx` (385) + `pages/Reliquats.tsx` (163, sans route propre) | Logistique, Acheteur, Direction | Bookings par étape (fournisseur → transitaire → validation), relances, suivi des reliquats. |
| `/offres`, `/offres/:key` | `pages/Quotations.tsx` (162), `QuotationDetail.tsx` (75) | Rôles avec prix | Demandes de prix aux fournisseurs, offres spontanées, contre-offres, comparatif, acceptation (crée ou met à jour la fiche et la met au panier). |
| `/marques`, `/marques/:id` | `pages/Brands.tsx` (240) | Designer, Acheteur | Espace par marque : charte, images, packs, consigne de mockup. |
| `/fournisseurs`, `/fournisseurs/:id` | `pages/Suppliers.tsx` (76), `SupplierDetail.tsx` (561) | Acheteur, Finance, Logistique | Fiche fournisseur, contacts, conditions (devise, acompte, délai du solde), accès portail, logo, audit. |
| `/finance` | `pages/Finance.tsx` (114) | Finance, Direction | Échéances, paiements, factures. |
| `/journal` | `pages/Journal.tsx` (154) | Pilote, Direction | Journal des actions avec lien vers l'objet. |
| `/parametres` | `pages/Settings.tsx` (769) | Tous (contenu selon les droits) | Accès fournisseurs, utilisateurs, nouvel utilisateur, mots de passe, accès temporaire, capacité des designers, devises, matrice des droits, données de démo, règles de calcul (coût de revient, coefficients des grilles), tampon société, CGA PDF, taille d'affichage. |

### 2.2 Écrans hors layout

| Route | Fichier | Usage |
|---|---|---|
| `/mobile` | `pages/Mobile.tsx` (302) | Signature des proformas et validation des packs sur téléphone |
| `/validation` | `pages/PackValidation.tsx` (93) | Valideurs : liste et diaporama des packs, valider ou refuser avec commentaire |

### 2.3 Portail fournisseur (`/portail`, `src/portal/`)

Le portail est en FR, EN et ZH. La langue par défaut est le chinois pour un fournisseur en Chine, l'anglais sinon (`PortalLayout.tsx:13-15`). Les tâches sont calculées par **une seule fonction**, `src/portal/supplierActions.ts`. Ses types de tâches sont : late, pfUpload, split, amendment, booking, bookingProposal, loadingDate, plan, docs, pack, dieCut, fields, compliance, message, rfq, offer. Ses niveaux d'urgence sont : late, week, soon.

| Route | Composant | Fonctionnalités |
|---|---|---|
| `/portail` | `PortalPages.tsx` (1 250) | Accueil : tâches regroupées par section (en retard, avant le départ, ensuite) |
| `produits`, `produits/:id` | `PortalProduct.tsx` | Galerie, fiche, pack à valider (`PackDecision`, `SupplierPackRounds`, `SupplierPackFiles`, `SupplierDisplay`), commandes |
| `commandes` | `PortalFlow.tsx` | Liste unique avec filtres ; statut calculé depuis les conteneurs ; retard (nouvelle date et motif) et demandes de modification (`OrderChanges.tsx`) |
| `proformas` | `PortalPages.tsx` | Dépôt des PI et des versions |
| `quotations`, `offres` | `PortalOffers.tsx` | Répondre aux demandes de prix, offres spontanées, contre-offres |
| `packs` | `PortalPages.tsx` | Packs à valider, die cuts |
| `conformite` | `SupplierCompliance.tsx` | Réponses aux demandes de conformité (champs, composants, fichiers) |
| `booking`, `chargement` | `PortalPages.tsx` | Prise en compte du booking, plan de chargement, dates de chargement |
| `conteneurs` | `PortalPages.tsx`, `BulkDocs.tsx` | Dépôt groupé des documents, rattachés au conteneur d'après le nom de fichier |
| `finance`, `profil` | `PortalPages.tsx` | Échéances et demande de preuve de paiement ; profil et contacts |

### 2.4 Portail transitaire (`/transitaire/:etape`, `src/forwarder/`)

Les étapes sont `a-booker | pret | en-mer | au-port | livres` (`fwd.ts`). Les documents requis sont `BL.pdf`, `Invoice.pdf` et `Packing List.xlsx` (`REQUIRED_DOCS`). Le transitaire ne voit que ses conteneurs (`forwarderOwns`, `store.ts:1432`). Le portail est en FR, EN et ZH, en français par défaut pour Logfret (`ForwarderLayout.tsx:14-15`).

---

## 3. Modèle de données

### 3.1 Collections

| Collection | Contenu | Format d'identifiant | Lecture (RLS 0013) | Écriture (`can_write_doc` 0013) |
|---|---|---|---|---|
| `suppliers` | Fiches fournisseurs | libre (ex. code court) | Équipe ; le fournisseur lit la sienne ; le transitaire lit **toutes** les fiches | Équipe ; fournisseur (logo seulement, garde 0004 et 0008) |
| `brands` | Marques | libre | **Tout le monde** | Équipe |
| `products` | Produits et offres de prix (`Q-…`) | réf. JONAS (`freeProductId`, `store.ts:1519`) | Équipe avec Finance (sans Finance : via `docs_light`, sans prix) ; fournisseur : ses produits ; transitaire : **tous les produits hors offres** | Équipe ; fournisseur (ses produits, garde-fous) |
| `proformas` | Commandes et PI | `PF-AAAA-NNNN` ou `PF-AAAA-<CODE>-NN` ; reliquat `<racine>-<partie>` | Équipe avec Finance ; fournisseur : les siennes ; transitaire : celles qu'il booke | Équipe ; fournisseur ; transitaire (les siennes, **sans garde par champ**) |
| `containers` | Conteneurs | `PLAN-NNN` ou `PLAN-<CODE>-NNN` | Idem | Idem |
| `users` | Utilisateurs et paniers (`CART-…`) | id applicatif ; fournisseur `sup-…` | Équipe ; chacun lit sa propre fiche | Équipe (droits sensibles : `users.manage`) |
| `settings` | Document unique de paramètres | — | Équipe avec Finance ; les autres via `docs_light`, sans `landed` ni `priceParams` | Équipe (**sans restriction de rôle côté serveur**) |
| `journal` | Journal | — | Équipe avec Finance (sinon `docs_light`) | Insertion seule (0002, 0005) |
| `private` | Données réservées | `products:<REF>`, `containers:<ID>` | Qui voit les prix | Qui voit les prix |

### 3.2 Entités principales (`src/data/types.ts`, 1 186 lignes)

**Supplier**
- Identité : `id`, `name`, `shortName`, `country`, `flag`, `city`, `port`.
- Contact et présentation : `contact`, `contacts[]`, `color`, `mark`, `logo`.
- État et conditions : `active`, `terms{currency, depositPct, balanceDays}`, `lang` (zh, fr, en), `incoterm`, `audit`.

**Brand** : `assets`, `mockupPrompt`.

**Product**, regroupé par domaine :
- *Identification* : `id`, `ref`, `ean`, `codesPending`, `supplierRef`, `oldRef` (ancienne réf. TCI), `name`, `brandId`, `supplierId`.
- *Classification* : `rayon` (obligatoire), `univers`, `famille`, `sousFamille`, `sousSousFamille`, `saison`, `gamme`, `reappro`, `collection`, `gender`, `material`, `sizes`, `pack.type`.
- *Achat et logistique* :
  - prix : `paSupplier{price, currency}`, `pa` (€) ;
  - colisage et carton : `pcb`, `cbmCarton`, `cartonL/W/H/Kg`, `weight` ;
  - stock : `stock: Record<entrepôt, qté>`, `lots`.
- *Médias et contenus* :
  - visuels : `emoji`, `photo`, `photos`, `visuals` ;
  - couleur : `tint`, `color`, `pantone`, `colorHex` ;
  - textes : `description{en, fr}`, `designations`, `marketing`, `assortment`.
- *Développement* : `developed`, `devForced`, `devStage` (index de `DEV_STAGES` : Brief & idée, Design & concept, Échantillon, Validation, Prix & sourcing, Lancement, Production), `devDeadline`, `nextAction`, `targetQty`, `urgent`.
- *Pack* : `pack` (type, fichiers, die cut, validations par étape, display), `display`.
- *Conformité* : `ppwr`, `compliance`, `labelAdvice`, `packCheck`, `customs` (réservé), `aiResearch` (réservé).
- *Prix de vente* : `priceGrid` (réservé).
- *Référencement* : `matrix{values, checked, proposed}`.
- *Échanges* : `chat`, `chatRead`.
- *Traçabilité* : `createdFrom`, `imported`, `erpUpdate{at, source, fields[{label, erp, doc}]}` (écarts à reporter à la main dans l'ERP).

**Proforma**
- *Identification* : `id`, `supplierId`, `currency`, `title`.
- *Numéros* : `poNumber` (`PO-JONAS-N`), `piNumber`, `supplierOrder`, `tciOrder` (n° de commande TCI).
- *Sources et dates* : `sourceFiles`, `date`, `etd`, `eta`.
- *Statut et lignes* : `status`, `lines[{productId, qty, price, cbm?}]`.
- *Paiements* : `depositPct`, `depositAmount`, `depositPaid`, `balancePaid`, `balanceDue`, `balanceDays`, `depositProof`, `balanceProof`, `proofRequests`, `payments[]`.
- *Versions* : `documents`, `versions[]` (ProformaDoc : statut et signature `{at, by, role, date, etdWanted, replaces, forced{reason, checks}}`), `order` (PurchaseOrder, avec `draft`).
- *Expédition partielle* : `split{root, part, etdInitial, reason}`, `splitRequest`.
- *Évolutions de la commande* : `priceReview`, `reschedules`, `changeRequests[]`, `cancelled`, `cancelledLines`, `newProformaAsked`.
- *Booking et historique* : `booking` (BookingRequest : forwarder, ackAt, proposal{supplierOk, jonasOk}, shortNotice, answeredAt…), `history`, `imported`.

**Container**
- *Identification* : `id`, `number` (4 lettres + 7 chiffres), `label`, `supplierRef`, `clientRef`, `client`, `bookingNo`, `seal`, `type` (`40HC|40|20`), `status`, `checked`.
- *Acteurs et transport* : `supplierId`, `carrier`, `forwarder` (`Logfret | Kuehne + Nagel | Vente FOB`), `booking`, `fob`.
- *Chargement* : `loading{date, status: proposed|supplier|validated}`.
- *Ports et dates* : `portFrom`, `portTo`, `etdPlanned`, `etdReal`, `etaPlanned`, `etaRevised`, `etaReal`, `dateHistory`.
- *Arrivée* : `receivedOn`, `reception`, `warehouse`, `customs` (`en_cours|dedouane`), `deliveryDate`.
- *Plan de chargement* : `planValidated`, `planRequested`, `planProposed`, `planValidatedBy`, `planEdited`, `fwdConfirmedAt`.
- *Contenu et documents* : `allocations[{proformaId, productId, qty}]`, `documents`, `docFiles`, `bl{…}`.

**User**
- *Identité et rôle* : `id`, `name`, `role`, `active`, `login`.
- *Rattachements* : `validationStep`, `designerName`, `supplierId`, `forwarder`.
- *Droits* : `accessAt`, `extraPerms[]`, `tempRole{role, until}`.

**Settings**
- *Capacités* : `defaultCapacity` (40), `capacity`.
- *Change* : `fx{EUR:1, USD:0.93, CNY:0.128}`.
- *Société* : `company` (dont `gs1Prefix`, défaut `370157`).
- *Listes et classification* : `lists`, `classTree`, `classCodes`, `classLeaves`.
- *Contenus et calculs* : `visualPrompts`, `landed`, `priceParams`, `ppwr`.
- *Intégrations* : `mailVia` (`gmail|resend`), `driveClientId`.

**Quotation** (rangée dans `products`, `kind: 'quotation'`)
- *Origine* : `rfq | spontanee`.
- *Statuts* : `demande | en_attente | negociation | acceptee | refusee`.
- *Négociation* : `rounds`.

**SupplierCart** (rangé dans `users`, id `CART-<fournisseur>`).

**JournalEntry**.

### 3.3 Statuts

| Objet | Valeurs (ordre) | Libellés |
|---|---|---|
| Proforma | `a_signer → en_dev → en_production → booke → en_transit → arrive` | À signer, En dev, En production, Booké, En transit, Arrivé |
| Version de PI | `a_signer`, `signee`, `annulee`, `refusee`, `remplacee` | |
| Conteneur | `a_booker → booking_demande → booke → en_transit → arrive` | |
| Date de chargement | `proposed → supplier → validated` | |
| Pack | étapes `VALIDATION_STEPS = ['direction','moinard','fournisseur']`, avec `MOINARD_OFF = true` (`types.ts:109`) ; types de fichiers brief, diecut, oldpack, pack, crea, quality | |
| Offre de prix | `demande`, `en_attente`, `negociation`, `acceptee`, `refusee` | |

### 3.4 Relations implicites (non contraintes en base)

| De | Vers | Champ | Remarque |
|---|---|---|---|
| Product | Supplier | `supplierId` | Colonne générée `supplier_id` (RLS) |
| Product | Brand | `brandId` | Une marque « connue » peut n'exister que dans les produits (`store.ts:5290`) |
| Product | Classification | `rayon`/`famille`/`sousFamille`/`sousSousFamille` | **Par libellé**, pas par code ni par identifiant |
| Product | Users (designer) | `pack.designer` = `User.designerName` | Par nom |
| Proforma | Supplier | `supplierId` | |
| Proforma.lines | Product | `productId` | |
| Proforma (reliquat) | Proforma racine | `split.root`, id `<racine>-<partie>` | |
| Container | Supplier | `supplierId` | |
| Container.allocations | Proforma × Product | `proformaId`, `productId` | Le statut de la proforma est déduit des conteneurs |
| Container / Proforma | Transitaire | `forwarder` / `booking.forwarder` | Colonne générée `forwarder` |
| Quotation | Product | `productId`, `sourceProductId` | Verrouillés pour le fournisseur |
| private | Product / Container | id `products:<REF>` | |
| User (fournisseur) | Supplier | `supplierId` ; `members.supplier_id` | |
| Product | ERP TCI | `ref`, `ean` (gencode TCI), `oldRef` ; Proforma `tciOrder` | Lien par code, sans synchronisation |

---

## 4. Rôles et droits

### 4.1 Matrice rôle × permission (`src/data/permissions.ts`, miroir serveur `has_perm` en 0009, 0011 et 0012)

✓ = accordé par le rôle. Les droits peuvent être étendus par utilisateur (`extraPerms`) ou par accès temporaire (`tempRole`).

| Permission | Pilote | Direction | Acheteur | Designer | Validateur | Finance | Logistique | Fournisseur | Transitaire |
|---|---|---|---|---|---|---|---|---|---|
| `proforma.sign` (signer, supprimer une proforma) | ✓ | ✓ | | | | | | | |
| `proforma.edit` | ✓ | | ✓ | | | | | | |
| `finance.pay` (paiements, preuves, taux de change) | ✓ | | | | | ✓ | | | |
| `finance.view` (voir les prix et montants) | ✓ | ✓ | ✓ | | | ✓ | | | |
| `pack.design` | ✓ | | | ✓ | | | | | |
| `pack.reject` | ✓ | ✓ | ✓ | | ✓ | | | | |
| `pack.legal` | ✓ | ✓ | | | | | | | |
| `dev.advance` | ✓ | | ✓ | | | | | | |
| `logistics.plan` | ✓ | ✓ | ✓ | | | | ✓ | | |
| `logistics.booking` | ✓ | ✓ | | | | | ✓ | | |
| `users.manage` | ✓ | ✓ (serveur depuis 0011) | | | | | | | |
| `pack.assign` | ✓ | ✓ | ✓ | | | | | | |
| `logistics.correct` | ✓ | | | | | | | | |
| Portail | | | | | | | | ✓ | ✓ |

**Modules visibles** (`ROLE_DEFS.modules`) :

| Rôle | Modules |
|---|---|
| Pilote, Direction | Tous, y compris Journal et Finance |
| Acheteur | home, proformas, produits, developpement, design, conteneurs, booking, fournisseurs, parametres |
| Designer | home, produits, developpement, design, parametres |
| Validateur | home, produits, design, parametres |
| Finance | home, proformas, fournisseurs, finance, parametres |
| Logistique | home, proformas, produits, conteneurs, booking, fournisseurs, parametres |

### 4.2 Règles transverses

- **Fonction `can(u, p)`** : vraie si `u.active` et si la permission est dans le rôle ou dans `extraPerms` (`permissions.ts`).
- **Accès temporaire** (`tempRole`) : valable jusqu'à la date incluse, heure de Paris. Il ne s'applique ni au fournisseur ni au transitaire. Seul le Pilote peut accorder un accès Pilote. Il est appliqué côté client (`effectiveUser`, `store.ts:128`) et côté serveur (0012).
- **Circuit pack** (`canValidateStep`, `permissions.ts:117`) :
  - le Pilote arbitre toutes les étapes ;
  - l'étape « fournisseur » est réservée au fournisseur du produit ;
  - l'étape « moinard » est faite par la Direction tant que `MOINARD_OFF` vaut vrai ;
  - pour les autres étapes, il faut `u.validationStep === step`.
- **Droits « implicites » de l'écran**, codés en dur, sans permission dédiée :
  - `canEditProduct` = Pilote, Direction, Acheteur (`store.ts:5225`) ;
  - `canForceSign` = Direction (`store.ts:2348`) ;
  - `canAskBooking` ;
  - `canQuote` ;
  - `canPriceGrid` ;
  - `canPpwr`.
- **Prix masqués à l'écran** (`pricesHidden`, `src/lib/prices.ts:26`) pour l'équipe sans `finance.view`. Côté serveur, les prix sont retirés en 0013.

### 4.3 Écarts entre l'écran et le serveur (à corriger en V2)

| # | Écran | Serveur | Effet |
|---|---|---|---|
| E1 | `addPayment`, `removePayment` et `setPaymentProof` acceptent `finance.pay` **ou** `proforma.sign` (`store.ts:938-950`) | 0009 exige `finance.pay` dès que `depositPaid`, `balancePaid` ou une preuve change (`0009:126-131`) | La Direction se voit proposer une action que le serveur refuse **[incertain : selon les migrations réellement appliquées]** |
| E2 | Classification et listes réservées à Pilote, Direction et Acheteur (`store.ts:809, 855-861`) | Tout membre de l'équipe peut écrire `settings` | Pas de protection serveur du référentiel |
| E3 | Édition produit réservée à Pilote, Direction et Acheteur | Toute l'équipe peut écrire `products` (hors prix pour qui n'a pas la Finance) | Idem |
| E4 | Booking, circuit pack, dates de chargement, acceptation d'un reliquat : règles détaillées dans `isAllowed` | Seule la **création** d'une demande de booking est contrôlée (0009) | Contournable par appel direct |
| E5 | Le transitaire n'agit que sur ses conteneurs confirmés | Il écrit tout le document de ses conteneurs et proformas, sans garde par champ (`can_write_doc`, 0013:217) | Risque d'altération |
| E6 | Prix masqués aux rôles sans Finance | Le transitaire lit en direct **tous** les produits hors offres, `pa` et `paSupplier` compris (`docs_read`, 0013:203-206) | Fuite possible des prix d'achat vers un tiers **[à confirmer par un test RLS]** |

---

## 5. Migrations Supabase 0001 à 0013

| N° | Objet | Contenu principal |
|---|---|---|
| 0001 | Socle | **Table et déclencheur** : table `docs` (CHECK sur 8 collections ; colonnes générées `supplier_id` = id pour les fournisseurs, sinon `data->>'supplierId'` ; `forwarder` = `data->>'forwarder'` ou `booking->>'forwarder'`) ; déclencheur `touch_docs` (`updated_at`, `updated_by`). **Membres et rôles** : table `members` (CHECK sur les rôles) ; fonctions `my_member`, `my_role`, `my_supplier`, `my_forwarder`, `is_team`. **RLS** : l'équipe lit tout ; brands et settings sont lisibles par tous ; le fournisseur lit ses suppliers, products, proformas et containers ; le transitaire lit ses conteneurs et proformas, plus tous les suppliers et products ; `docs_write` ; `members_admin` réservé au Pilote. **Infrastructure** : publication Realtime ; bucket `files`. |
| 0002 | Fichiers et journal | Accès aux fichiers par périmètre (`can_access_file`, `my_forwarder_slug`) ; suppression de fichiers réservée à l'équipe ; journal en **ajout seul** (`docs_insert`, `docs_update`, `docs_delete` ; `can_write_doc` exclut `journal`). |
| 0003 | Garde-fou fournisseur | Déclencheur `docs_supplier_guard` : le fournisseur ne supprime rien, sauf ses conteneurs `a_booker` ou `booking_demande` sans n° de booking. Il ne modifie pas `supplierId`, `depositPaid`, `balancePaid`, `depositProof`, `balanceProof` ni `cancelled` d'une proforma, ni `ref`, `ean`, `brandId` ou `supplierId` d'un produit. |
| 0004 | Logo fournisseur | Le fournisseur peut modifier **seulement** le logo de sa fiche. **Défaut** : la migration recrée `docs_write FOR ALL`, ce qui rouvre l'écriture du journal. |
| 0005 | Audit de sécurité | Retire `docs_write` (journal de nouveau en ajout seul) ; transitaires sans offres de prix (partie absente de la base selon 0010) ; reliquat admis avec acompte payé si la proforma parente l'a payé ; le fournisseur ne signe pas une version ; offres de prix : le fournisseur n'accepte pas et ne modifie pas une offre close ; champs verrouillés `supplierId`, `kind`, `origin`, `productId`, `sourceProductId`. |
| 0006 | Durcissement | `revoke execute` pour anon et public sur les fonctions SECURITY DEFINER ; `rls_auto_enable` ; `search_path` de `touch_docs`. |
| 0007 | Verrou commande signée (fournisseur) | Une commande signée a ses prix et quantités figés pour le fournisseur (`pf_lines_locked`), sauf s'il accepte une expédition partielle demandée par JONAS (`pf_lines_after_split`). La version signée ne peut être ni retirée ni modifiée. |
| 0008 | Contrôles d'engagement | **Fonctions** : `pf_changed_products`, `pf_accepted_requests`, `pf_has_signed`, `pf_locked` (signée ou statut ≠ `a_signer`), `pf_engaged` (statut ≠ `a_signer`, signée, `booking.answeredAt`, acompte ou solde payé), `ean13_ok`, `product_identified`. **Garde fournisseur** : avenant JONAS accepté par le fournisseur admis ; pas d'avenant « jonas » créé par le fournisseur ; il ne décide pas de ses propres demandes. **Nouveau déclencheur `docs_team_guard`** : (1) pas de suppression d'une commande engagée ; (2) prix et quantités figés, sauf nouvelle version signée, demande ou avenant accepté, split, splitRequest, priceReview, changement de devise, ou statut `en_transit`/`arrive` ; (3) à la signature : lignes identiques à la PI (première signature), aucun prix ni quantité ≤ 0, produit identifié ; sinon forçage réservé à la Direction avec un motif d'au moins 5 caractères. |
| 0009 | Données réservées et droits | **Fonctions** : `has_perm(p)` (miroir de `ROLE_DEFS`, avec `extraPerms` et `user.active`) ; collection `private` ajoutée au CHECK ; `private_keys`. **Déclencheur `docs_private_split`** : il range les champs réservés dans `private` pour l'équipe et la clé de service, et les ignore pour le fournisseur et le transitaire ; les données existantes sont reprises. **Déclencheur `docs_rights_guard`** : supprimer ou signer une proforma demande `proforma.sign` ; paiements et preuves demandent `finance.pay` ; créer une demande de booking demande `logistics.booking` ou `logistics.plan` ; changer le rôle, `extraPerms`, l'activité, `supplierId`, `forwarder` ou `validationStep` d'un utilisateur (hors panier) demande `users.manage`. |
| 0010 | Transitaires sans offres | `docs_read` : les transitaires ne lisent plus les offres de prix. Commentaire : « appliquée en production le 19/12/2026 ». |
| 0011 | Direction | `has_perm` donne aussi `users.manage` à la Direction. |
| 0012 | Accès temporaire côté serveur | `has_perm` tient compte de `tempRole` jusqu'à la date incluse (heure de Paris), hors fournisseur et transitaire. Déclencheur `docs_temprole_guard` : `users.manage` requis, pas sur soi-même, seul le Pilote accorde un accès Pilote. |
| 0013 | Prix réservés à la Finance | **Fonctions** : `sees_prices()`, `money_text`, `price_keys`. **Champs protégés** : produits `pa`, `paSupplier`, `priceGrid`, `customs`, `aiResearch` ; proformas `depositAmount`, `payments`, `priceReview`, `depositProof`, `balanceProof` ; conteneurs `fob`, `client`, `clientRef`, `label` ; paramètres `landed`, `priceParams` ; codes de matrice `CO01`, `CO08`, `CO09`, `CO10`. **Retrait et restauration** : fonctions `strip_*` et `restore_*` ; déclencheur `docs_0_restore_prices`, qui passe en premier par ordre alphabétique. **Équipe sans `finance.view`** : offre de prix interdite, création de commande refusée. **Lecture et écriture** : `docs_read` restreint ; `can_write_doc` réserve `private` à qui voit les prix ; RPC `docs_light`, `save_docs`, `delete_docs`. |

**Retours arrière disponibles** (`supabase/rollback/`) : `0007_0008`, `0009`, `0011`, `0012`, `0013`. Il n'y en a pas pour 0001 à 0006 ni pour 0010.

**État d'application en production [incertain] :**
- les messages de commit indiquent que 0007 et 0008 n'étaient « pas appliquées », 0009 « non appliqués » et 0011 « non déployées » au moment de leur écriture ;
- 0010 se déclare appliquée le 19/12/2026 ;
- les commentaires de 0010 et 0013 signalent des parties de 0005 absentes en base.

**Avant toute migration V2, il faut lister les déclencheurs, politiques et fonctions réellement présents en base** (requête sur `pg_trigger`, `pg_policies`, `pg_proc`). Cette vérification doit être faite par une personne habilitée : elle n'a pas pu l'être dans cet audit.

---

## 6. Intégrations

| Intégration | État | Fichiers | Remarques |
|---|---|---|---|
| Supabase Auth, Postgres, Storage, Realtime | **Branchée** (mode partagé) | `src/data/supabaseSync.ts`, `StoreProvider.tsx`, `supabase/` | Le mode démo fonctionne sans Supabase |
| Edge Functions d'accès | **Branchées** | `supabase/functions/acces-equipe`, `acces-fournisseur` ; `src/lib/teamAccess.ts`, `portalAccess.ts` | |
| Claude (Anthropic) | **Branchée** | `api/*.ts` (9 fonctions) ; `src/lib/aiResearch.ts`, `labelAdvice.ts`, `marketingAdvice.ts`, `packCheck.ts`, `proformaExtract.ts`, `blExtract.ts`, `translate.ts`, `frTexts.ts`, `complianceAi.ts` | Clé côté Vercel (variable d'environnement) |
| OpenAI (`gpt-image-1`) | **Branchée** | `api/coloris.ts`, `api/visuels.ts` ; `src/lib/colorways.ts`, `visuals.ts` | |
| Photoroom | **Branchée** | `api/visuels.ts` | |
| Resend | **Branchée**, au choix (`settings.mailVia`) | `api/envoi-mail.ts` ; `src/lib/mail/outbox.ts`, `templates.ts` | Destinataires lus en base |
| Gmail | **Branchée**, côté navigateur, au choix | `src/lib/mail/gmail.ts` (Google Identity Services, portée `gmail.send`) | Le mail part de la boîte de l'utilisateur |
| Google Drive | **Branchée en lecture seule** | `src/lib/drive.ts`, `components/DriveDocs.tsx` (portée `drive.readonly`, `settings.driveClientId`) | Sert à rechercher des documents existants ; pas d'écriture ni de rangement |
| SMTP Google Workspace | **Branchée** (mails d'authentification Supabase) | `supabase/README.md` | |
| Google Calendar, Chat, Sheets | **Non branchées** | — | |
| ERP TCI | **Non branchée en direct** | `src/lib/erp.ts` (MCP « Stock jonas », seulement dans un artifact claude.ai), `ErpTag.tsx`, `excelImport.ts`, `productSheet.ts`, `priceGridImport.ts`, `orderCommand.ts`, `PriceGrid.tsx:360-370` | **Imports** : arborescence, fiches, grilles de prix, commandes, BC PDF TCI. **Export** « Import GT ERP » (onglet xlsx avec colonne CLASSIFICATION = code TCI). **Écarts** : `erpUpdate` liste les écarts à reporter **à la main**. **Stock** : local (`ProductDetail.tsx:867`). |
| WhatsApp, connecteur MCP plateforme | **Prévus, non faits** (`supabase/README.md`, « Suite prévue ») | — | |
| Transitaires (Logfret, Kuehne + Nagel) | Portail web uniquement, sans EDI ni API | `src/forwarder/` | |

---

## 7. Classification (point capital)

> Principe pour la V2 : conserver **à l'identique** les libellés, les codes, l'arborescence, les feuilles et les correspondances avec les articles. **Aucune valeur ne doit être renommée, fusionnée ou normalisée sans validation explicite.**

### 7.1 Deux référentiels distincts

| | Référentiel A : arborescence des Paramètres | Référentiel B : arborescence de la matrice de référencement |
|---|---|---|
| Stockage | Base (document `settings`) : `classTree`, `classCodes`, `classLeaves` | Code source : `MATRIX_ARBO`, dans `src/data/matrixData.ts` (généré depuis « Matrice_referencement_produit_Jonas.xlsx », onglet Arborescence, avec l'en-tête « Ne pas modifier à la main ») |
| Contenu | **Inconnu de cet audit** : il est en base de production. Il a probablement été importé d'un fichier TCI au format codes **[incertain]**. | 845 sous-sous-familles, 205 sous-familles, 59 familles, 15 rayons |
| Utilisé par | Fiche produit (rayon › famille › sous-famille › sous-sous-famille), listes, filtres, IA, export grille ERP | Champ matrice `CL01` (et `CL02` à `CL04` calculés) |
| Lien avec le produit | Par **libellé** (champs texte du produit) | Par **code** dans la valeur `CL01` (`"<code> – <libellé>"`) |

Les deux référentiels **ne sont pas synchronisés**. Un même produit peut avoir `rayon = "BAGAGERIE"` dans A et `CL02 = "BAGAGERIE & VOYAGE"` dans B. L'audit utilisateur du 18/12/2026 signale d'ailleurs des doublons « BAGAGERIE & VOYAGE / BAGAGERIE / Bagagerie ».

### 7.2 Référentiel A : format exact

**Types** (`src/data/types.ts:998-1003, 1143`) :

```ts
type ClassTree = Record<string /* rayon */, Record<string /* famille */, string[] /* sous-familles */>>;
settings.classTree?:   ClassTree;
settings.classCodes?:  Record<string /* clé */, string /* code TCI */>;
settings.classLeaves?: Record<string /* "R › F › SF" */, string[] /* sous-sous-familles */>;
```

**Clé d'un nœud** (`store.ts:5089`) : `classKey = (...parts) => parts.join(' › ')`. Le séparateur est **espace, U+203A (›), espace**.

| Niveau | Clé dans `classCodes` | Exemple de clé | Exemple de code |
|---|---|---|---|
| Rayon | `RAYON` | `MAISON & DÉCO` | `2501` |
| Famille | `RAYON › FAMILLE` | `MAISON & DÉCO › DÉCORATION` | `2501.01` |
| Sous-famille | `RAYON › FAMILLE › SOUS-FAMILLE` | `MAISON & DÉCO › DÉCORATION › Décoration murale` | `2501.01.01` |
| Sous-sous-famille | `RAYON › FAMILLE › SOUS-FAMILLE › SOUS-SOUS-FAMILLE` | `… › Décoration murale › Miroirs` | `2501.01.01.02` |

Remarques :
- les exemples ci-dessus sont tirés de `MATRIX_ARBO` pour illustrer le format. Les valeurs réelles de A sont en base ;
- le 4e niveau de clé existe dans `classCodes` (`classTreeImport.ts:53`), bien que le commentaire du type n'en cite que 3 ;
- `classLeaves` est indexé par la clé à 3 niveaux.

**Les libellés sont conservés tels qu'importés** : casse, accents, esperluettes et espaces internes ne sont pas modifiés. L'import ne fait qu'un `trim` (`classTreeImport.ts:30`). La V2 doit stocker le libellé original octet pour octet et garder la clé texte comme identifiant de correspondance pendant la migration.

### 7.3 Champs de classification sur la fiche produit

Ce sont des champs **texte libres** :

| Champ | Lien avec un référentiel |
|---|---|
| `rayon` (obligatoire), `famille`, `sousFamille`, `sousSousFamille` | Référentiel A |
| `univers`, `saison`, `gamme`, `collection`, `gender`, `material`, `sizes`, `pack.type` | Listes (7.4) |
| `reappro` | Code de `REAPPRO_TYPES` (7.5) |

Aucun code ni identifiant de nœud n'est stocké sur le produit. Le code TCI d'un produit se **déduit** à la volée : `classCodes[classKey(rayon, famille, sousFamille, sousSousFamille)]`, en ne gardant que les niveaux renseignés (`PriceGrid.tsx:365`).

### 7.4 Listes (`settings.lists`, `ListKey`)

Les clés sont : `univers`, `rayon`, `famille`, `sousFamille`, `collection`, `saison`, `gamme`, `gender`, `material`, `sizes`, `packType` (`types.ts:1011`). Les libellés sont dans `LIST_LABELS` (`store.ts:4985`).

**Valeurs par défaut** (`DEFAULT_LISTS`, `store.ts:5001-5073`), utilisées tant que la liste n'a pas été personnalisée :

| Liste | Valeurs par défaut |
|---|---|
| univers (12) | Maison ; Cuisine & table ; Hygiène & beauté ; Parfumerie ; Mode & accessoires ; Textile ; Chaussures ; Bagagerie ; Épicerie ; Bricolage & jardin ; Loisirs & enfant ; Fêtes & saisonnier |
| rayon (8 + 38) | **Plateforme** : Accessoires, Bagagerie, Beauté, Chaussures, Divers, Jardin, Maison, Parfumerie. **« Base TCI »** : ARTICLES MENAGERS, ACCESSOIRES BEAUTE, ART DE LA TABLE, HYGIENE DU QUOTIDIEN, PARFUMERIE, PARAPHARMACIE, ACCESSOIRES DE MODE FEMME, ACCESSOIRES DE MODE HOMME, SOIN CORPS ET CHEVEUX, PAPETERIE, BRICOLAGE, PRODUITS D'ENTRETIEN, USTENSILE DE CUISINE, RANGEMENT & BUANDERIE, CUISSON, CONSERVATION, CHAUSSURE FEMME, CHAUSSURE HOMME, CHAUSSURE ENFANT, LINGE DE MAISON & LITERIE, SALLE DE BAIN & WC, DÉCORATION, MAROQUINERIE, MAQUILLAGE, VALISES, ACCESSOIRES DE BAGAGES, CHARIOTS ET SACS, JEUX ET JOUETS, FESTIF, PLEIN AIR, MOBILIER, APPAREIL DE CUISINE, ELECTRICITE ECLAIRAGE, EMBALLAGES, JETABLE, EPICERIE SUCREE, EPICERIE SALEE, SOIN DU LINGE |
| famille, sousFamille, sizes | vides (famille et sous-famille sont gérées par l'arbre) |
| saison (11) | Permanent, Printemps-Été, Automne-Hiver, Noël, Ramadan, Rentrée, Saint-Valentin, Fête des mères, Fête des pères, Halloween, Pâques |
| gamme | Premier prix, Cœur de gamme, Premium |
| collection | Nouveauté, Permanent |
| gender | Femme, Homme, Mixte, Enfant, Bébé |
| material (16) | À préciser, ABS, Bambou, Bois, Céramique, Coton, Cuir, EVA, Métal, Papier / carton, Plastique, Polycarbonate, Polyester, PVC, Textile, Verre |
| packType (11) | À définir, Bandeau, Boîte, Boîte + papier de soie, Carte + crochet, Carton imprimé, Coffret rigide, Étiquette volante, Étui, Hangtag, Polybag |

**Valeurs proposées à l'écran** (`listValues`, `store.ts:5134`) : la liste des Paramètres (ou la liste par défaut), **plus toutes les valeurs déjà utilisées par des produits**, dédoublonnées sans tenir compte de la casse, dans l'ordre d'apparition.

**Les valeurs effectivement utilisées en production sont inconnues de cet audit.** Elles doivent être extraites de la base, champ par champ, avant migration.

### 7.5 Codification réappro (`REAPPRO_TYPES`, `types.ts:1168-1182`)

| Code | Libellé | RAV |
|---|---|---|
| D0 | Discount par défaut | 0 |
| DW | 20/80 FDR | W |
| DP | 80/20 FDR | P |
| DO | PUB | O |
| D4 | DESTOCKAGE | 4 |
| D5 | EN SUPPRESSION | 5 |
| DF | FIN DE VIE | F |
| D3 | FDR LOCAL | 3 |
| DM | MAXI 0.5 | M |
| DX | MAXI 1 | 0 |
| DY | MAXI 1.5 | 0 |
| DZ | MAXI 2 | 0 |
| CROSS | CROSS MARKET | (vide) |

À la saisie, le code est contrôlé en majuscules (`store.ts:5313-5314`).

### 7.6 Règles de fonctionnement de la classification

1. **Options en cascade** (`store.ts:5114-5132`) :
   - `familleOptions(rayon)` = familles de l'arbre pour ce rayon, plus les familles déjà portées par des produits de ce rayon ;
   - `sousFamilleOptions` et `sousSousFamilleOptions` suivent le même principe ;
   - dédoublonnage sans tenir compte de la casse et tri `localeCompare(…, 'fr')`.

   Attention : la **recherche** dans l'arbre et parmi les produits se fait **avec la casse exacte** (`p.rayon === rayon`).
2. **Effacement des niveaux inférieurs** quand on change un niveau supérieur et que la valeur inférieure n'est plus compatible (`ProductInfoView.tsx:441-449`, même logique dans `ProductEdit.tsx`).
3. **Auto-alimentation de l'arbre** : toute valeur saisie sur une fiche (`updateProducts`) est ajoutée à `classTree` et `classLeaves` (`treeAdd` et `leafAdd`, `store.ts:5091-5110`, appelés dans `store.ts:3850-3913`). Cet enrichissement **n'attribue pas de code**.
4. **Ajout manuel d'un nœud** (`addClassNode`, `store.ts:3988`) : sans code.
5. **Retrait d'un nœud** (`removeClassNode`, `store.ts:4002-4016`) :
   - l'écran le refuse si un produit l'utilise (`ClassTreeBox.tsx:47-60`) ; **ce contrôle n'existe qu'à l'écran** ;
   - le retrait **ne nettoie pas** `classCodes` ni les `classLeaves` du nœud retiré, ce qui laisse des codes orphelins.
6. **Renommer une valeur de liste** (`renameListValue`, `store.ts:4018-4031`) :
   - la valeur est renommée sur toutes les fiches ;
   - si la cible existe déjà (sans tenir compte de la casse), les deux valeurs sont fusionnées ;
   - **`classTree`, `classCodes` et `classLeaves` ne sont pas répercutés.**
7. **Import d'arborescence** (`src/lib/classTreeImport.ts`, `importClassTree` `store.ts:3993-4001`). Deux formats sont lus, dans **toutes** les feuilles du classeur. Le résultat le plus riche (familles + sous-familles + feuilles) est retenu.
   - **Format a, tableau** : une ligne d'en-tête parmi les 15 premières. Les en-têtes sont normalisés (sans accents, en minuscules, lettres seules) : `rayon`, `famille`, `sousfamille`, `soussousfamille`, `coderayon`, `codefamille`, `codesousfamille`, `codesoussousfamille`.
   - **Format b, liste indentée par codes** : colonne A = code `^\d+(\.\d+){0,3}$`, colonne B = libellé. La profondeur est le nombre de segments (`2501` rayon, `2501.01` famille, `2501.01.01` sous-famille, `2501.01.01.01` sous-sous-famille).
   - **Effet de l'import** :
     - l'arbre, les codes et les feuilles sont **remplacés entièrement**, après confirmation ;
     - les rayons du fichier passent en tête de la liste `rayon` ;
     - les rayons d'un import précédent sont retirés de la liste s'ils ne sont plus dans le fichier et qu'aucun produit ne les utilise ;
     - **les fiches produit gardent leurs valeurs** : aucune reclassification automatique.
8. **Droits** : à l'écran, Pilote, Direction et Acheteur (`canEditProduct`, `store.ts:855-861`). Aucune restriction propre côté serveur (écart E2).
9. **Classification par IA** :
   - `api/recherche-ia.ts` ne propose une classification **que parmi les valeurs existantes** ;
   - la proposition est revérifiée contre les options (`src/lib/aiResearch.ts:45-52`) ;
   - elle est appliquée d'office **seulement si la famille du produit est vide** (`store.ts:2536-2549`).
10. **Export vers l'ERP** : l'onglet « Import GT ERP » de la grille tarifaire contient une colonne `CLASSIFICATION` égale au code du niveau le plus fin renseigné (`PriceGrid.tsx:360-370`). C'est **le seul lien sortant entre la classification et TCI**.
11. **Aucune validation** dans `productPatchErrors` (`store.ts:5274-5328`) ne vérifie que le rayon, la famille ou la sous-famille existent dans l'arbre.

### 7.7 Référentiel B : `MATRIX_ARBO` (matrice de référencement)

- **Format d'une entrée** : `[code, sous-sous-famille, rayon, famille, sous-famille]`, par exemple `['2501.01.01.02', 'Miroirs', 'MAISON & DÉCO', 'DÉCORATION', 'Décoration murale']`.
- **Rayons** (code → libellé) :

| Code | Rayon |
|---|---|
| 2501 | MAISON & DÉCO |
| 2502 | ENTRETIEN & DROGUERIE |
| 2503 | CUISINE & ART DE LA TABLE |
| 2504 | HYGIÈNE & BEAUTÉ |
| 2505 | TEXTILE & MODE |
| 2506 | ÉPICERIE & BOISSONS |
| 2507 | BAGAGERIE & VOYAGE |
| 2508 | BRICOLAGE, AUTO & ÉLECTRICITÉ |
| 2509 | JARDIN & PLEIN AIR |
| 2510 | JOUETS & LOISIRS CRÉATIFS |
| 2511 | PAPETERIE & BUREAU |
| 2512 | MULTIMÉDIA & ÉLECTRONIQUE |
| 2513 | SPORT |
| 2514 | ANIMALERIE |
| 2515 | FÊTES & SAISONNIER |

- **Champs de la matrice** (bloc « CLASSEMENT JONAS ») :
  - `CL01` « Sous-sous-famille (liste arbo 4 niveaux) », liste `ARBO`, valeur stockée `"<code> – <libellé>"` (tiret demi-cadratin U+2013, `matrix.ts:204` `arboLabel`) ;
  - `CL02` « Rayon (auto) », `CL03` « Famille (auto) » et `CL04` « Sous-famille (auto) », calculés en cherchant l'entrée dont le code est un **préfixe** de `CL01` (`arboOf`, `matrix.ts:203` ; `autoValues`, `matrix.ts:247`) ;
  - `CL05` « Saison » ;
  - `CL06` « Collection ».
- **Pré-remplissage depuis la fiche** (`factValues`, `matrix.ts:172-177`) :
  - `CL01` ← `p.sousSousFamille`, c'est-à-dire un libellé **sans code**, qui ne correspond donc à aucune entrée `ARBO` tant qu'il n'est pas choisi dans la liste ;
  - `CL02` à `CL04` ← `rayon`, `famille`, `sousFamille` du référentiel A ;
  - `CL05` ← `saison` ;
  - `CL06` ← `collection`.
- **Listes propres** (`MATRIX_LISTS`) : SAISON (15 valeurs, **différentes** de `DEFAULT_LISTS.saison`), ASSORT, STATUT, REGIME, etc.
- **Volumes** : 277 champs (`MATRIX_FIELDS`) ; codes JONAS dans `src/data/matrixCodes.ts` ; traduction chinoise dans `src/i18n/matrixZh.ts`.

### 7.8 Risques et incertitudes sur la classification

| # | Risque | Gravité |
|---|---|---|
| C1 | Le contenu réel de `classTree`, `classCodes` et `classLeaves` en production est inconnu de cet audit | Bloquant pour la migration : extraction obligatoire |
| C2 | Les deux référentiels A et B divergent : libellés de rayons différents, deux listes de saisons | Élevée |
| C3 | Produits liés par libellé : une faute de frappe ou une différence de casse crée un nœud « fantôme » par auto-alimentation | Élevée |
| C4 | Nœuds ajoutés depuis les fiches **sans code TCI** : le code ERP est vide à l'export | Moyenne |
| C5 | Codes orphelins après un retrait ou un renommage | Moyenne |
| C6 | Doublons de rayons constatés (BAGAGERIE…), dont le mélange plateforme / TCI dans la liste par défaut | Moyenne (décision métier, **ne pas fusionner sans validation**) |
| C7 | Aucune protection serveur du référentiel | Moyenne |

### 7.9 Exigences pour une migration fidèle (liste de contrôle V2)

1. **Extraire tel quel**, depuis la base de production et avec autorisation : `settings.classTree`, `settings.classCodes`, `settings.classLeaves`, `settings.lists`. Calculer leur empreinte (hash) pour vérifier ensuite l'égalité.
2. **Extraire pour chaque produit** les valeurs de `rayon`, `famille`, `sousFamille`, `sousSousFamille`, `univers`, `saison`, `gamme`, `collection`, `gender`, `material`, `sizes`, `pack.type`, `reappro` et `matrix.values.CL01…CL06`.
3. **Créer des tables de nœuds** :
   - identifiant technique, niveau, parent ;
   - libellé **original** ;
   - code TCI (nullable) ;
   - clé texte V1 (`R › F › SF › SSF`), conservée comme clé de correspondance ;
   - source : import TCI, ajout manuel ou auto-ajout.
4. **Importer `MATRIX_ARBO` comme référentiel distinct** (référentiel « matrice »), avec ses 845 codes. Ne pas le fusionner avec A sans décision métier. Proposer une table de correspondance A ↔ B à faire valider.
5. **Relier chaque produit à son nœud** par la clé texte exacte. Lister les produits dont la combinaison n'existe pas dans l'arbre : ce sont des orphelins, **à conserver tels quels** et signalés, jamais corrigés automatiquement.
6. **Reprendre les listes** : la valeur personnalisée si elle existe, sinon `DEFAULT_LISTS`, plus les valeurs utilisées. Garder l'ordre.
7. **Contrôles d'égalité** avant et après : nombre de nœuds par niveau, nombre de codes, recalcul de chaque `classKey` et comparaison avec la V1, export « Import GT ERP » identique pour un échantillon.
8. **Reprendre `REAPPRO_TYPES` à l'identique** : code, libellé, RAV.

---

## 8. Qualité

### 8.1 Volumétrie

Le total est d'environ 89 800 lignes dans `src/`, `api/`, `supabase/`, `docs/`, `tests/` et `scripts/`.

| Fichier | Lignes | Commentaire |
|---|---|---|
| `src/index.css` | 19 138 | Feuille unique, pas de design system |
| `src/data/store.ts` | 5 746 | État, 175 actions, règles, calculs, libellés : tout est mélangé |
| `src/i18n/dict.ts` / `zh.ts` | 2 670 / 1 333 | |
| `src/pages/ProformaDetail.tsx` | 1 686 | |
| `src/pages/Design.tsx` | 1 474 | |
| `src/portal/PortalPages.tsx` | 1 250 | |
| `src/data/types.ts` | 1 186 | |
| `src/components/ComplianceTab.tsx` | 1 135 | |
| `src/lib/compliance.ts` | 971 | |
| `src/pages/ProductDetail.tsx` | 910 | 13 onglets |
| `src/pages/Proformas.tsx` | 869 | |
| `src/data/seed.ts` | 848 | Données de démo |
| `src/pages/Settings.tsx` | 769 | |

### 8.2 Tests

- **Playwright e2e** : 125 fichiers de spécifications et 329 tests (`tests/e2e/`), avec les fixtures `fixtures.ts` (clé localStorage lue dans la source, navigation HashRouter). Ils tournent en **mode démo**. Quelques spécifications simulent Supabase : `sync*.spec`, `private-data.spec`, `gmail-send.spec`.
- **Couverture fonctionnelle notable** : classification (`classification.spec.ts`, `class-tree-import.spec.ts`), matrice, grille de prix, règles de prix, booking, design, données privées, signature et expédition partielle (plusieurs specs).
- **Absences** :
  - aucun test unitaire (pas de vitest ni de jest) ;
  - aucun test SQL, RLS ou déclencheur ;
  - aucun test des fonctions `api/` ;
  - aucun test de charge.
- Le dossier `test-results/` contient des artefacts PDF de tests.

### 8.3 Dette technique

1. **Monolithe d'état** : `store.ts` concentre droits, règles, calculs et réducteur. Une règle est souvent codée trois fois : dans `isAllowed`, dans le réducteur et dans un déclencheur SQL.
2. **Règles dupliquées entre TypeScript et PL/pgSQL**, sans test de cohérence : `signChecks` ↔ 0008, `PRICE_KEYS` ↔ 0013, `ROLE_DEFS` ↔ `has_perm`.
3. **Valeurs codées en dur** : capacités, ports (`LOADING_PORTS`, `DEST_PORTS`, `store.ts:674-701`), clients conteneur (JONAS, RAVATE, MAA, `store.ts:672`), transitaires, taux de change par défaut, `MOINARD_OFF`.
4. **Valeurs par défaut implicites** :
   - `createContainer` et `autoLoad` créent des 40HC Le Havre → Péronne avec Logfret sans demander la taille (`store.ts:3304, 3565`) ;
   - le transitaire par défaut est le dernier utilisé pour ce fournisseur, sinon Logfret (`defaultForwarder`, `store.ts:2401`).
5. **README racine daté** : il décrit un « prototype front-end » et un circuit pack David → Direction → Moinard → Fournisseur, alors que le code suit Direction → (Moinard désactivé) → Fournisseur.
6. **Journal** : plafonné à 3 000 entrées côté client et sans valeur probante.
7. **Ergonomie** : 13 onglets sur la fiche produit ; matières en texte libre ; stock à 0 ; dollar saisi à la main (0,93). Ces points sont rapportés par l'audit utilisateur `docs/MODIFICATIONS_JONAS_BUYING.md`.

### 8.4 Points fragiles relevés dans le code

| # | Constat | Source |
|---|---|---|
| F1 | `confirmBooking` **fabrique** un n° de booking `BK-…`, la compagnie « MSC », un n° de conteneur `MSCU…` et un plomb `SL…` si ces valeurs manquent | `store.ts:3620-3630` |
| F2 | `allocate` **n'impose ni plafond ni entier positif** (seul `setAllocationQty` est plafonné par `maxAllocQty`), d'où un risque de sur-affectation hors écran | `store.ts:958-967, 3256-3265` |
| F3 | `payments()` exclut les proformas annulées et les commandes en attente du fournisseur, mais **pas** les proformas `a_signer` non signées : des échéances apparaissent avant tout engagement | `store.ts:5699-5733` |
| F4 | Écart de droits de paiement entre l'écran et le serveur (E1) | `store.ts:938-950` ; 0009 |
| F5 | `removeClassNode` et `renameListValue` ne répercutent rien sur les codes | `store.ts:4002-4031` |
| F6 | Identifiants générés côté client (proformas, conteneurs, paiements `pay-<horodatage><aléa>`) | `store.ts:2183-2226, 3162` |
| F7 | `assignPendingCodes` : le commentaire promet des codes « définitifs », mais seuls les codes du document sont repris. Sinon, la réf. et l'EAN restent à saisir à la main | `store.ts:1620-1645` |
| F8 | `forceArrived` marque un conteneur arrivé **sans mouvement de stock** | `store.ts:3754` |
| F9 | Tâches de fond (IA, mails) exécutées dans le navigateur de chaque utilisateur | `components/Layout.tsx` |
| F10 | 0004 rouvrait l'écriture du journal (corrigé par 0005) : illustre le risque de régression sans test SQL | migrations 0004, 0005 |

### 8.5 Sécurité

| # | Constat | Gravité |
|---|---|---|
| S1 | `scripts/members.json` **suivi par git** : 4 comptes avec de vrais e-mails de collaborateurs | Moyenne (données personnelles dans l'historique git ; retrait et purge à décider) |
| S2 | URL du projet Supabase et clé publique en dur, en repli, dans `api/_membre.ts`, `api/envoi-mail.ts` et `scripts/seed-supabase.ts`. La clé publique n'est pas secrète, mais cela fige l'environnement | Faible |
| S3 | Le transitaire lit tous les produits, prix d'achat compris, et toutes les fiches fournisseurs (E6) | Élevée **[à confirmer par un test RLS]** |
| S4 | Le transitaire écrit ses conteneurs et proformas sans garde par champ (E5) | Élevée |
| S5 | Règles métier contournables par l'API Supabase directe (E2, E3, E4) | Élevée |
| S6 | Migrations 0007 à 0013 appliquées en production (vérifié le 20/12/2026) ; parties de 0005 à recontrôler | Moyenne |
| S7 | Fournisseurs et transitaires en compte e-mail et mot de passe, sans MFA. Équipe en lien magique puis mot de passe, sans SSO Google Workspace | Moyenne |
| S8 | Bucket unique `files` avec des règles par préfixe de chemin : pas d'antivirus, pas de quotas, pas de rétention | Moyenne |
| S9 | Points positifs : RLS active, `revoke` sur les fonctions SECURITY DEFINER (0006), clés IA uniquement côté serveur, destinataires de mails lus en base, CORS restreint sur les Edge Functions, champs réservés séparés (`private`) | — |

---

## 9. À réutiliser tel quel / à refondre

### 9.1 À réutiliser (logique et données ; à porter dans un module partagé testé unitairement)

| Élément | Source | Pourquoi |
|---|---|---|
| Matrice des rôles et permissions, `canValidateStep`, accès temporaire | `src/data/permissions.ts`, 0009, 0011, 0012 | Validée et comprise par les équipes |
| Calculs logistiques : `roundToCarton`, `lineCbm`, `CONTAINER_CAPACITY`, `CONTAINER_PAYLOAD`, `maxAllocQty`, `capacityOf` | `store.ts:1647, 5370, 5447-5563` ; `types.ts:927` | Règles validées (« ne pas casser » dans l'audit utilisateur) |
| Coût de revient (`landedCost`, `DEFAULT_LANDED`, règle UE, incoterms) | `store.ts:1999-2069` | |
| Finances : `balanceSchedule`, `proformaTotals`, `depositDue`, `paymentLeft` | `store.ts:1472, 5477-5733` | |
| Engagement des commandes : `piDiffs`, `signChecks`, `pfLocked`, `pfEngaged`, `applySplit`, avenants | `store.ts:2121-2384, 2252-2319` ; 0007, 0008 | Cœur du processus d'achat |
| Codes : `eanCheck`, `validEan`, `nextJonasCodes`, `jonasCodesFor`, `manualCodes`, `freeProductId`, `isProvisionalRef` | `store.ts:567, 1519-1606` | |
| Statuts dérivés : `syncProformaStatuses`, `syncPackStatuses`, `devStatusOf`, `packState` | `store.ts:602, 4883, 4923, 5424` | |
| Classification : données, import d'arborescence, `classKey`, `REAPPRO_TYPES`, `DEFAULT_LISTS`, `MATRIX_ARBO`, `MATRIX_FIELDS`, `MATRIX_LISTS` | section 7 | Imposé par le cahier des charges |
| PPWR et conformité (`ppwr.ts`, `compliance.ts`, `LEGISLATIONS`, `REQUEST_ITEMS`) | `src/lib/` | Contenu réglementaire déjà rédigé |
| Parseurs d'import : PI (`proformaExtract`), BL (`blExtract`), fiches (`productSheet`), grilles (`priceGridImport`), commandes (`excelImport`), packing list, arborescence | `src/lib/` | Évitent des doubles saisies |
| Prompts IA et schémas zod | `api/*.ts` | |
| Moteur de tâches fournisseur | `src/portal/supplierActions.ts` | Modèle « une seule fonction » à généraliser à tous les rôles |
| Tableau de bord et notifications | `src/lib/dashboard.ts`, `src/data/notifications.ts` | |
| Dictionnaires FR, EN, ZH | `src/i18n/` | |
| Scénarios e2e | `tests/e2e/` | À relire comme spécification fonctionnelle et à rejouer sur la V2 |
| Règles SQL des déclencheurs | `supabase/migrations/0003-0013` | Spécification des contrôles serveur |

### 9.2 À refondre

| Élément V1 | Refonte V2 |
|---|---|
| Table `docs` jsonb unique | Schéma relationnel (produits, nœuds de classification, fournisseurs, commandes, lignes, versions, conteneurs, affectations, paiements, documents) avec clés étrangères et contraintes |
| `isAllowed` côté client | Commandes métier côté serveur, avec droits et règles en un seul endroit, puis appelées par l'écran |
| Chargement complet et fusion à trois | API paginée, verrouillage optimiste par version, événements temps réel ciblés |
| Journal client | Journal d'audit serveur immuable (qui, quoi, avant, après) |
| Paramètres en document unique | Tables de référentiels versionnées |
| Bucket `files` | DAM et GED : métadonnées, versions, rattachement à la fiche article, droits, rétention, antivirus |
| ERP par fichiers | Connecteur TCI : lecture stock et articles, puis écriture, avec journal des écarts (remplace `erpUpdate`) |
| Stock local | Stock lu depuis l'ERP ; réceptions rapprochées |
| Fiche produit à 13 onglets | Fiche article 360° (PIM, DAM, GED, achats, logistique, conformité) |
| `index.css` de 19 000 lignes | Design system (jetons, composants) |
| Tâches IA et mails dans le navigateur | File de tâches serveur, reprise sur erreur |
| Auth lien magique et mot de passe | SSO Google Workspace pour l'équipe ; comptes externes avec MFA |
| Vercel et Supabase SaaS | Hébergement OVHcloud (cahier des charges) |
| Valeurs fabriquées (`confirmBooking`) et défauts implicites | Saisie explicite ou valeurs issues du transitaire |
| `scripts/members.json` et configuration en dur | Secrets et configuration par environnement, sans données personnelles dans git |

---

## 10. Sources lues (principales)

**Configuration et documentation**
- `package.json`, `vercel.json`, `.gitignore`, `.env.example`, `.github/workflows/ci.yml`.
- `README.md`, `supabase/README.md`, `docs/MODIFICATIONS_JONAS_BUYING.md`, `docs/guides/*`.

**Application**
- `src/App.tsx`, `src/components/Layout.tsx`, `Landing.tsx`, `ClassTreeBox.tsx`, `PriceGrid.tsx`, `ProductInfoView.tsx`.
- `src/data/` : `store.ts`, `types.ts`, `permissions.ts`, `remote.ts`, `supabaseSync.ts`, `StoreProvider.tsx`, `syncMerge.ts`, `matrixData.ts`, `notifications.ts`.
- `src/lib/` : `classTreeImport.ts`, `matrix.ts`, `prices.ts`, `ppwr.ts`, `compliance.ts`, `erp.ts`, `drive.ts`, `mail/gmail.ts`, `teamAccess.ts`, `aiResearch.ts`, `dashboard.ts`.
- `src/portal/supplierActions.ts`, `src/forwarder/fwd.ts`, en-têtes de tous les fichiers de `src/pages`, `src/portal` et `src/forwarder`.

**Serveur, base et tests**
- `api/_membre.ts`, `api/envoi-mail.ts` et la liste des fonctions `api/`.
- `supabase/functions/acces-equipe`, `acces-fournisseur`.
- `supabase/migrations/0001` à `0013`, `supabase/rollback/*`.
- `scripts/seed-supabase.ts`, `scripts/members.json` (structure seulement).
- `tests/e2e/fixtures.ts` et la liste des spécifications.
