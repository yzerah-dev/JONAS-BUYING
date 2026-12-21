# Sécurité applicative de Jonas Pilot V2

Ce document décrit ce que **le code** garantit. La sécurité du serveur (pare-feu, mises à jour, sauvegardes, supervision) est décrite dans les documents de déploiement OVH.

## 1. Connexion

| Mesure | Détail |
|---|---|
| Google Workspace | OpenID Connect avec PKCE (S256), `state` et `nonce` à usage unique, signature du jeton vérifiée avec les clés publiques Google, domaine limité aux domaines Jonas (`GOOGLE_HOSTED_DOMAINS`). Portées demandées : `openid email profile` uniquement. |
| Mot de passe | PBKDF2-SHA256, 600 000 itérations, sel aléatoire. Même délai et même message que le compte existe ou non. |
| Double facteur | Code TOTP à 6 chiffres (application d'authentification), obligatoire pour les comptes qui l'exigent. |
| Tentatives | Blocage après plusieurs échecs sur 15 minutes, par e-mail et par adresse IP. Toutes les tentatives sont tracées. |
| Session | Jeton aléatoire ; seule son empreinte SHA-256 est en base. Cookie `HttpOnly`, `Secure`, `SameSite=Lax`. Durée : 12 h (interne), 8 h (externe). Expiration après 120 minutes d'inactivité. Révocable. |
| Démonstration | La connexion par profil de démonstration n'existe qu'en aperçu et en dev. **En production, l'API refuse de démarrer** si elle est activée. Le jeu de démonstration refuse de se charger en beta et en production. |

## 2. Droits

- **Rôles (RBAC)** : 23 rôles (16 internes, 7 externes), 58 permissions, définis dans `shared/permissions.ts`. Les permissions sensibles (prix d'achat, banque, taux de change, administration) sont signalées.
- **Rôles de la V1 repris à l'identique** (décision de la direction du 21/12/2026) : Pilote, Direction, Acheteur, Designer, Validation pack, Finance, Logistique, Fournisseur, Transitaire. Les 17 comptes V1 gardent leur rôle. La matrice V1 est recopiée telle quelle dans `shared/roles-v1.ts` ; un test la compare au fichier V1 (`src/data/permissions.ts`). Les 14 autres rôles du cahier des charges restent disponibles, sans compte.
- **Exceptions de droit** : un droit V1 donné en plus du rôle devient une exception permanente ; un accès temporaire V1 encore valable devient une exception qui expire le lendemain de sa date de fin, à 0 h, heure de Paris.

### Traduction des droits V1 en droits V2

| V1 | V2 |
|---|---|
| Module Proformas | consulter commandes, rétroplanning, litiges, qualité |
| Module Produits | consulter articles, médias, conformité |
| Module Développement | consulter articles, sourcing |
| Module Design | consulter projets design, médias, conformité |
| Modules Conteneurs, Booking | consulter la logistique |
| Module Fournisseurs | consulter les fournisseurs |
| Module Finance | consulter la finance, documents financiers, reporting |
| Module Journal | journal d'audit |
| Tous les modules (Pilote, Direction) | cockpit direction |
| Toute l'équipe | lire et déposer des documents (V1 : règle 104), assistant IA (règle 103) |
| Signer les proformas | valider les commandes, les modifier, valider un paiement, taux de change, sourcing, fournisseurs, litiges, qualité |
| Modifier le statut des proformas | modifier les commandes et le rétroplanning, saisir les prix d'achat, demander un paiement, sourcing, fournisseurs, litiges, qualité |
| Enregistrer les paiements | demander et confirmer un paiement, taux de change, vérifier un changement de banque, grille de prix de vente |
| Voir montants et acomptes | prix d'achat, de revient, de vente, marges, clients, finance, documents financiers, coordonnées bancaires |
| Artwork, die cut, envoi des packs | travailler sur les projets design, déposer des médias |
| Refuser un pack | valider les BAT |
| Valider la partie légale | valider la conformité et les documents |
| Réaffecter les packs | attribuer les tâches des autres |
| Faire avancer le développement | modifier les articles |
| Consolidation, bookings, corrections | bookings, conteneurs, réceptions |
| Gérer les utilisateurs | gérer les utilisateurs et les droits |
| Remplir la palette des produits (entrepôt ; Logistique, Direction, Acheteur — V1 du 21/12/2026) | remplir la palette des produits (`pim.palette.write`) : niveau « palette » seulement |
| Modifier une fiche produit (Pilote, Direction, Acheteur) | modifier, importer, exporter les articles, déposer des médias, saisir les prix de vente |
| Pilote | tous les droits internes (accès complet) |

Circuits de validation : l'étape 1 du BAT (graphisme) est ouverte à la Direction, comme l'étape « Direction » de la V1. L'étape 2 (mentions) est ouverte à la Validation pack et à la Direction, comme l'étape « partie légale » de la V1. Le Pilote peut agir à chaque étape (arbitrage V1).

Écarts assumés, imposés par une règle de la V2 :
- **Paiements à trois personnes.** En V1, la Finance enregistre seule un paiement. En V2, une personne demande (Acheteur ou Finance), une autre valide (Direction ou Pilote), une troisième confirme (Finance ou Pilote).
- **Corrections logistiques.** La V2 ne distingue pas encore « corriger un plan validé ou un conteneur en transit » de la consolidation. Le droit V1 en plus d'Appro (`logistics.correct`) est donc déjà couvert par son rôle.
- **Tâches automatiques des métiers sans compte** (décision de la direction du 21/12/2026). Aucun compte V1 n'a les rôles Réglementaire, Marketing ou Qualité. Leurs tâches automatiques vont donc à « Validation pack » (contrôle du dossier documentaire, contrôle des mentions du BAT) et à « Direction » (validation marketing du BAT, programmation de l'inspection finale). Les responsables des étapes du planning de commande suivent la même règle. Le dossier documentaire est contrôlé **article par article** : en V1, « Validation pack » ouvre les fiches produit mais pas les commandes. Sur une base déjà installée, seules les règles restées telles qu'à l'origine sont modifiées ; les délais et priorités réglés par l'administrateur sont gardés.
- **Périmètres (ABAC)** : un compte peut être limité à des marques, des branches de classification, des fournisseurs. Chaque liste et chaque fiche applique le périmètre côté serveur (`productScopeSql`, `orderScopeSql`, `containerScopeSql`, `documentScopeSql`, `mediaScopeSql`).
- **Comptes externes** (fournisseur, usine, transitaire, laboratoire…) : ils ne gardent que les permissions `portail.*`, quel que soit le rôle attribué par erreur. Un fournisseur ne voit que ses commandes, jamais les brouillons ni celles en attente de validation interne, et jamais les commandes des autres.
- **Palette des produits** (V1 du 21/12/2026) : remplie par l'entrepôt JONAS, plus demandée au fournisseur. Une seule règle pour l'écran et le serveur (`canWritePackaging`, `shared/permissions.ts`) : « Modifier les articles » ouvre tous les niveaux de conditionnement ; « Remplir la palette des produits » ouvre la palette seule ; un compte externe n'écrit jamais. Le niveau palette n'est renvoyé ni sur la fiche article ni sur le BAT d'un compte externe. Sur une base déjà installée, un droit nouveau est donné aux rôles qui l'ont par défaut ; les droits réglés par l'administrateur ne bougent pas.
- **Photo principale d'un article** (V1 du 21/12/2026) : choisie par le serveur au dépôt (`shared/photos.ts`) : demandée explicitement, ou premier visuel de l'article, ou nom de fichier qui désigne mieux l'article (« RÉF$all » > « RÉF », réf. JONAS, EAN, réf. TCI ou fournisseur). Le choix est tracé dans le journal.
- **Montants vus par le fournisseur** (décision de la direction du 21/12/2026, comme en V1) : il voit le montant et l'acompte de ses propres commandes, dans la devise de la commande. Le serveur ne lui envoie jamais la conversion en € (taux de référence JONAS) ni la liste des paiements ; l'état de l'acompte (« payé » / « à venir ») vient d'un paiement « acompte » confirmé par la Finance (`depositState`, `shared/portal.ts`).
- **Élément invisible = introuvable** : un élément hors périmètre répond 404 (pas 403), pour ne pas révéler son existence.
- **Masquage des champs** : prix d'achat, prix de revient, marge, coordonnées bancaires (affichées « •••• 1234 ») ne sortent de l'API que pour les permissions correspondantes. Le journal retire aussi ces champs.

## 3. Écritures

| Mesure | Détail |
|---|---|
| Protection CSRF | Toute écriture doit porter l'en-tête `X-Pilot: 1`, impossible à poser depuis un autre site. |
| Validation | Toute entrée est vérifiée (zod) : types, longueurs, formats (numéro de conteneur ISO 6346, EAN…). |
| Conflits | Chaque fiche porte un numéro de version ; une écriture sur une version périmée est refusée (« quelqu'un a modifié cette fiche entre-temps »). |
| Séparation des tâches | Paiement : demandeur, valideur et confirmateur sont trois personnes différentes (API et base). |
| Journal | Chaque action est enregistrée (qui, quand, quoi, avant / après), en ajout seul. |
| Erreurs | Aucun détail technique n'est renvoyé à l'écran ; l'erreur est enregistrée côté serveur. |

## 4. Fichiers

- Le type réel est lu dans le contenu (signature binaire), pas dans le nom : un exécutable renommé en PDF est refusé.
- Taille maximale : 250 Mo.
- Stockage par empreinte SHA-256 : pas de doublon, chemin sans nom utilisateur.
- Antivirus ClamAV en tâche de fond. Tant que l'analyse n'est pas faite, le fichier n'est diffusé qu'à la personne qui l'a déposé ; un fichier infecté est bloqué pour tous (quarantaine). Sans antivirus configuré (aperçu, dev), le fichier est marqué « Non analysé ». Un fichier refusé par l'antivirus pour sa taille reste bloqué et la tâche échoue avec un motif lisible.
- Une version de document validée est verrouillée en base.
- Chaque consultation d'un document confidentiel est tracée (`document_access_log`).

## 5. En-têtes et transport

- HTTPS obligatoire (Caddy), HSTS, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` sur l'API, politique de sécurité du contenu stricte sur le front.
- Les secrets (base, Google, Anthropic) sont lus dans des fichiers montés en lecture seule, jamais dans le code ni dans les journaux.

## 6. Tests automatiques

Les règles d'argent, de droits et de dates sont couvertes par `tests/api/` :

- `droits.test.ts` : 16 tests (périmètres, comptes externes, masquage des prix, des coûts de transport, de l'encours de crédit et de la banque, 404 hors périmètre, CSRF, sessions, connexion démo interdite en production).
- `pim.test.ts` : 4 tests (création et modification en masse : droits, classification active, périmètre, tout ou rien, journal).
- `ged.test.ts` : 2 tests (journal des consultations ; diffusion selon l'antivirus).
- `antivirus.test.ts` : 3 tests du worker face à un faux serveur clamd (verdict enregistré ; fichier trop gros pour l'antivirus : bloqué, échec immédiat avec motif ; antivirus injoignable : nouvel essai, fichier toujours bloqué).
- `liens.test.ts` : 4 tests (aucun lien mort dans les notifications, le cockpit et la recherche ; filtre des paiements réservé).
- `circuits.test.ts` : 10 tests (validation de commande, portail fournisseur, circuit BAT, projet validé non réouvrable, paiements à trois personnes, conflit de version et EAN, prix d'achat interdit au designer, contrôle du type de fichier et doublon, tâche automatique sur certificat, tâches jamais confiées à un externe).
- `migration.test.ts` : 10 tests de la reprise V1 (dont rôles V1, droit en plus et accès temporaire).
- `roles-v1.test.ts` : 9 tests (matrice identique au fichier V1, droits de chaque rôle V1, fin d'accès temporaire, signature réservée à la Direction, partie légale du BAT, ajout des rôles sur une base déjà installée, aucune tâche automatique sans destinataire, tâches réglementaires reçues et ouvertes par « Validation pack », changement d'équipe sur une base déjà installée).
- `socle.test.ts` (4) et `seed.test.ts` (1) : schéma et référentiels, classification V1 identique et protégée, valeurs V1 d'un article résolues sans rien inventer, jeu de démonstration fictif et refusé en production.
- Tests des écrans : `tests/e2e/beta.spec.ts`, 9 parcours (Playwright, sur l'aperçu).

Total au 21/12/2026 : **63 tests d'API et 9 parcours d'écran, tous au vert.**
