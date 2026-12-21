# Annexe : règles métier de Pilot V1 à conserver

Cette annexe accompagne [../01-audit-v1.md](../01-audit-v1.md). Les règles ont été relevées dans le code au 20/12/2026, en lecture seule.

## Comment lire les tableaux

**Colonne « Contrôle »**

| Valeur | Signification |
|---|---|
| **Serveur (00xx)** | La règle est imposée par une migration Supabase : déclencheur, politique RLS ou fonction. Elle ne vaut que si cette migration est réellement appliquée en production, ce qui est **incertain** pour 0007 à 0013 (voir l'audit, section 5). |
| **Serveur (Edge)** ou **Serveur (api)** | La règle est imposée par une fonction serveur (Supabase Edge ou Vercel). |
| **Écran seulement** | La règle n'est vérifiée que dans le navigateur (`isAllowed` ou le réducteur de `src/data/store.ts`, ou un composant). Elle peut être contournée par un appel direct à l'API. **En V2, elle doit passer côté serveur.** |
| **Serveur partiel** | Le serveur n'en contrôle qu'une partie, précisée dans la règle. |

**Signes et abréviations**

- ★ signale les 10 règles jugées les plus critiques (synthèse en fin de document).
- `store.ts` désigne `src/data/store.ts`.
- `00xx` désigne `supabase/migrations/00xx_*.sql`.

---

## A. Commandes et proformas

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 1 | Un identifiant de proforma suit le format `PF-AAAA-NNNN` quand JONAS la crée, et `PF-AAAA-<CODE fournisseur>-NN` quand le fournisseur la crée. Un reliquat prend l'identifiant `<racine>-<partie>`. | `store.ts:2206`, `store.ts:2252-2319` | Écran seulement (identifiant généré côté client) |
| 2 | Un numéro de bon de commande suit le format `PO-JONAS-N`. | `store.ts:2197` | Écran seulement |
| 3 | Pour créer une proforma, il faut un titre, une semaine d'expédition (ETD) et au moins une ligne. Chaque ligne doit avoir une quantité > 0 et un prix ≥ 0. Un nouveau produit doit avoir une désignation, un PCB > 0 et un CBM carton > 0. Une réf. JONAS existante ne peut pas être recréée. Une réf. fournisseur ne peut désigner qu'un seul produit de ce fournisseur. | `store.ts:1150-1156`, `store.ts:1493-1513` | Écran seulement |
| 4 | Le fournisseur ne crée une proforma que pour lui-même et avec sa PI jointe. Une proforma qu'il crée ne peut pas porter de paiement, d'annulation ni d'acompte payé. | `store.ts:1154` ; `0008:150-160` | Serveur partiel (0008 : paiement, annulation, acompte) |
| 5 | Dans l'équipe, seules les personnes qui ont accès à la Finance (`finance.view`) peuvent créer une commande. | `0013:184` | Serveur (0013) |
| 6 | Les quantités commandées par JONAS sont arrondies **au colis supérieur** (multiple du PCB). | `store.ts:1647-1659` | Écran seulement |
| 7 | Le dépôt d'une PI suit trois conditions. Le fournisseur ne dépose que sur ses commandes qui ne sont plus en brouillon. Aucun dépôt n'est possible sur une commande en transit, arrivée ou sur un reliquat (partie > 1). Après signature, une nouvelle version exige un **motif**. | `store.ts:1193-1202` | Écran seulement |
| 8 | Premier dépôt de PI : les lignes du fichier remplacent celles de la commande. Un prix différent de la commande va en « revue de prix » et le prix commandé est conservé. **La signature est impossible tant que la revue de prix n'est pas traitée.** | `store.ts:2899-2961`, `store.ts:1253` | Écran seulement |
| 9 ★ | Contrôles avant signature. **Trois cas bloquent** : lignes différentes du fichier de la PI (première signature), prix ou quantité ≤ 0, produit sans réf. JONAS ni EAN valide. **Quatre cas n'alertent que** : EAN, marque, n° de PI, réf. provisoire `PROV-`. | `store.ts:2326-2377` ; `0008:304-322` | Serveur (0008) pour les 3 cas bloquants, plus l'écran |
| 10 ★ | Seule la **Direction** peut forcer une signature malgré un contrôle bloquant, avec un **motif d'au moins 5 caractères**. Le forçage est tracé dans `signature.forced{reason, checks}`. | `store.ts:2348`, `store.ts:1255-1258` ; `0008:294-303` | Serveur (0008) |
| 11 | Signer demande le droit `proforma.sign` et une semaine d'expédition souhaitée (`etdWanted`). | `store.ts:1247-1260` ; `0009:116-125` | Serveur (0009) pour le droit ; écran pour `etdWanted` |
| 12 | Effets de la signature : (1) le statut passe de `a_signer` à `en_dev` ; (2) l'ETD prend la valeur de la date souhaitée ; (3) l'échéance du solde devient date souhaitée + délai du fournisseur, sauf si le solde est payé ou si la marchandise est déjà partie ; (4) la version précédente passe à « annulée » ; (5) les produits créés depuis le portail reçoivent la réf. et le gencode du document s'ils sont libres et valides, sinon ces codes restent à saisir sur la fiche ; (6) les die cuts manquants passent à « demandé ». | `store.ts:2988-3057`, `store.ts:1608-1645` | Écran seulement |
| 13 | Le fournisseur ne signe jamais une proforma ni une version. | `0005` ; `0008:146-149` | Serveur (0005, 0008) |
| 14 ★ | **Une commande verrouillée a ses prix et ses quantités figés.** Elle est verrouillée dès qu'une version est signée ou que son statut n'est plus `a_signer`. Le serveur admet sept exceptions : nouvelle version signée, demande ou avenant accepté, expédition partielle (`split`, `splitRequest`), revue de prix, changement de devise, statut en transit ou arrivé. | `store.ts:2384`, `store.ts:2134-2143` ; `0007` ; `0008:267-286` | Serveur (0007 pour le fournisseur, 0008 pour l'équipe) |
| 15 ★ | Une commande signée se modifie seulement de deux façons. Une **demande de modification** du fournisseur est décidée par JONAS. Un **avenant** de JONAS est accepté ou refusé par le fournisseur. Dans les deux cas : motif d'au moins 3 caractères, quantité > 0, prix ≥ 0, une seule demande en attente par produit, rien après le départ. Une demande acceptée s'applique comme une modification de ligne. | `store.ts:1226-1246`, `store.ts:3085-3124` | Serveur partiel (0008:190-205 : qui décide quoi ; 0008:267-286 : application) |
| 16 ★ | Une commande **engagée** ne se supprime pas, elle s'**annule avec un motif**. Elle est engagée dès qu'elle est signée, que son statut n'est plus `a_signer`, que son booking a reçu une réponse ou que son acompte ou son solde est payé. | `store.ts:2121-2125`, `store.ts:995-998` ; `0008:259-265` | Serveur (0008) |
| 17 | Supprimer une proforma demande le droit `proforma.sign`. | `store.ts:2125` ; `0009:110-115` | Serveur (0009) |
| 18 | Avant signature, JONAS peut demander au fournisseur une nouvelle PI, avec un motif obligatoire. | `store.ts:1262-1267` | Écran seulement |
| 19 | Refuser une version de PI demande `proforma.sign` et un motif. | `store.ts:1247-1250` | Écran seulement |
| 20 | Le fournisseur peut reporter son départ : nouvelle date au moins égale à aujourd'hui et motif d'au moins 3 caractères, sauf si la commande est annulée, en transit ou arrivée. Le report décale aussi les conteneurs dédiés à la commande. | `store.ts:1221-1225`, `store.ts:3064` | Écran seulement |
| 21 | Quand JONAS change la semaine d'expédition, c'est impossible en transit ou arrivé. L'ETA est décalée d'autant. L'échéance du solde est recalculée, sauf si le solde est payé ou la marchandise partie. | `store.ts:926-937`, `store.ts:3266-3277` | Écran seulement |
| 22 | Le statut d'une proforma **découle de ses conteneurs**. Quand toutes ses quantités sont affectées, elle prend le statut du conteneur le moins avancé (booké, en transit ou arrivé). | `store.ts:602-621` | Écran seulement |
| 23 | Une proforma passe de `en_dev` à `en_production` quand tous les packs de ses produits sont validés. Elle revient à `en_dev` si un pack est rouvert avant le booking. | `store.ts:4883` | Écran seulement |
| 24 | Le fournisseur ne voit pas une commande tant qu'elle est en brouillon (`order.draft`). La commande lui est envoyée par « demander la proforma », ce qui exige au moins une ligne. | `store.ts:1161-1164`, `store.ts:1200` | Écran seulement |

## B. Expéditions partielles et reliquats

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 25 ★ | **Demande d'expédition partielle.** Elle n'est possible qu'aux statuts `en_dev`, `en_production` ou `booke`, et vient du fournisseur ou de JONAS (droit de booking ou de signature). Elle exige un motif et une date pour le reliquat. Pour chaque ligne, la quantité « maintenant » doit être au moins égale à ce qui est déjà expédié et au plus égale à la quantité commandée. Le total doit rester strictement entre 0 et le total commandé. | `store.ts:1165-1178` | Écran seulement |
| 26 | C'est l'**autre partie** qui accepte, le Pilote pouvant tout. Côté JONAS, accepter est réservé à qui voit les prix. Chacune des deux parties peut refuser. | `store.ts:1179-1191` | Serveur partiel (0007 : acceptation fournisseur admise via `pf_lines_after_split`) |
| 27 ★ | Effets de l'acceptation : un reliquat `<racine>-<partie>` est créé. L'acompte est **réparti au prorata** et le solde du reliquat n'est pas payé. Les quantités en trop sont retirées des conteneurs qui ne sont pas partis. | `store.ts:2252-2319` | Serveur partiel (0005 : un reliquat avec acompte payé est admis si la proforma parente l'a payé) |

## C. Paiements et échéances

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 28 | Les conditions par défaut d'un fournisseur sont : EUR, **acompte de 30 %**, **solde à 7 jours**. Chaque nouvelle proforma reprend les conditions de la fiche fournisseur. | `store.ts:1483` ; `SupplierDetail.tsx:497` | Écran seulement |
| 29 | L'acompte est dû **7 jours après la date de signature**, ou 7 jours après la date de la proforma s'il n'y a pas de signature. | `store.ts:1472` | Écran seulement |
| 30 ★ | **Le solde a une échéance par conteneur.** Elle est calculée à partir de la date d'embarquement du BL, sinon du départ réel, sinon du départ prévu, à laquelle on ajoute le délai du fournisseur. La marchandise non chargée n'a pas d'échéance. Les règlements sont imputés aux échéances les plus anciennes. | `store.ts:5477` | Écran seulement |
| 31 | Au départ réel (`ship`), la date de départ est celle du jour et l'échéance du solde = départ réel + délai. | `store.ts:3638` | Écran seulement |
| 32 | Un règlement doit avoir un montant > 0, une date au format AAAA-MM-JJ, et ne pas dépasser le reste dû de plus de 0,01. L'échéance passe à « payée » quand le cumul atteint le dû à 0,01 près. Retirer un règlement recalcule l'état payé. | `store.ts:940-950`, `store.ts:3158-3185` | Écran seulement |
| 33 ★ | **Enregistrer un paiement ou une preuve de virement demande le droit `finance.pay`.** Attention : l'écran l'accorde aussi à `proforma.sign` (la Direction), ce qui est un écart avec le serveur. | `store.ts:938-950` ; `0009:126-131` | Serveur (0009), en exigeant `finance.pay` seul |
| 34 | Déposer la copie du virement marque l'échéance comme payée. | `store.ts:3278` | Écran seulement (le droit est contrôlé par 0009) |
| 35 | Le fournisseur peut demander une preuve de paiement, une seule fois par échéance et seulement si aucune preuve n'a été déposée. | `store.ts:1215-1220` | Écran seulement |
| 36 | Les montants sont affichés **par devise, jamais convertis** entre eux, par exemple « 12 000,00 USD + 3 000,00 € ». | `Dashboard.tsx:21` ; `PortalPages.tsx:58` | Écran seulement |
| 37 | Le montant de l'acompte est `depositAmount` s'il est saisi. Sinon, il vaut montant × pourcentage d'acompte. L'équivalent en conteneurs 40' est le CBM total divisé par 69. | `store.ts:5506-5525` | Écran seulement |

## D. Prix et données réservées

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 38 ★ | **Les prix sont réservés aux personnes qui ont `finance.view`.** Les champs concernés sont : (1) produits : `pa`, `paSupplier`, `priceGrid`, `customs`, `aiResearch` ; (2) proformas : `depositAmount`, `payments`, `priceReview`, preuves de virement ; (3) conteneurs : `fob`, `client`, `clientRef`, `label` ; (4) paramètres : `landed`, `priceParams` ; (5) codes de matrice : `CO01`, `CO08`, `CO09`, `CO10`. Le serveur retire ces champs à la lecture et les restaure à l'écriture. | `src/lib/prices.ts` ; `0013` | Serveur (0013) |
| 39 | Les offres de prix sont interdites, en lecture comme en écriture, à l'équipe sans accès Finance. Les transitaires ne les lisent pas. | `0013:180, 308` ; `0010` | Serveur (0010, 0013) |
| 40 | Les données réservées (douane, grille de prix, recherche IA, client, label et FOB d'un conteneur) sont rangées dans la collection `private`. Seul qui voit les prix peut les écrire. Si un fournisseur ou un transitaire les envoie, elles sont ignorées. | `0009:60-90` ; `0013:212-219` | Serveur (0009, 0013) |
| 41 | Les hypothèses du coût de revient et les coefficients des grilles sont réservés à la Direction, à la Finance et au Pilote. Le taux de remplissage doit être compris entre 0 et 100 %, les frais doivent être ≥ 0 et les coefficients compris entre 0 et 100. | `store.ts:847-854` | Écran seulement |
| 42 | Les taux de change sont saisis à la main et demandent `finance.pay`. Les valeurs par défaut sont EUR 1, USD 0,93, CNY 0,128. | `store.ts:97`, `store.ts:626-660` | Écran seulement |
| 43 | Les droits de douane et l'antidumping saisis doivent être compris entre 0 et 500 %. | `store.ts:811-812` | Écran seulement |

## E. Coût de revient

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 44 | **Prix de revient unitaire, rendu entrepôt et hors TVA.** Il se calcule en quatre étapes : (1) le PA est converti au taux de change ; (2) on ajoute le fret et les frais d'approche, répartis au m³ selon le conteneur de référence multiplié par le taux de remplissage ; (3) on ajoute les droits et l'antidumping, calculés sur la valeur CIF (PA + fret) ; (4) l'incoterm vaut FOB par défaut. | `store.ts:2029-2069` | Écran seulement |
| 45 | **Effet de l'incoterm et de l'origine.** CFR, CIF, CPT ou CIP : le fret est payé par le fournisseur. DAP, DDU, DPU ou DDP : la marchandise est livrée, sans frais d'approche. DDP : pas de droits. Fournisseur de l'UE : ni droits, ni antidumping, ni fret maritime. | `store.ts:2050-2066` | Écran seulement |
| 46 | Les hypothèses par défaut sont : fret 40HC à 3 500 USD, 40' à 3 200 USD, 20' à 2 200 USD ; frais d'approche de 900 € par conteneur ; remplissage de 90 % ; conteneur de référence 40HC. | `store.ts:1999` | Écran seulement |
| 47 | Le dernier prix payé est arrondi à 4 décimales. | `store.ts:2071` | Écran seulement |

## F. Produits, codes et identification

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 48 | La **réf. interne et l'EAN sont uniques** sur tout le catalogue. L'EAN-13 doit avoir une clé de contrôle valide. | `store.ts:5274-5300`, `store.ts:567` | Écran seulement |
| 49 | **Cohérence de la fiche produit.** PCB entier > 0. CBM carton > 0. Dimensions et poids du carton > 0 et < 10 000. Poids net du carton (poids × PCB) ≤ poids brut. Pas de valeur négative. Couleur au format `#RRGGBB`. Dates au format AAAA-MM-JJ. Étape de développement valide. Devise du PA parmi EUR, USD, CNY. Désignation et réf. non vides. Fournisseur, marque et designer connus. | `store.ts:5291-5328` | Écran seulement |
| 50 | La codification réappro doit appartenir à `REAPPRO_TYPES` (D0, DW, DP, DO, D4, D5, DF, D3, DM, DX, DY, DZ, CROSS). | `store.ts:5313-5314` ; `types.ts:1168-1182` | Écran seulement |
| 51 | **Codes JONAS d'un nouveau produit.** La réf. reprend le préfixe le plus fréquent chez ce fournisseur (par défaut `JO-N`), suivi d'un numéro sur au moins 3 chiffres. L'EAN se compose du préfixe GS1 de la société (par défaut `370157`), du numéro d'article suivant et de la clé. Les codes du document sont gardés s'ils sont libres et valides. | `store.ts:1536-1603` | Écran seulement |
| 52 | Un **produit identifié** a soit une réf. non vide qui ne commence pas par `PROV-`, soit des codes en attente, soit un EAN valide. Cette condition est obligatoire pour signer, sauf forçage. | `store.ts:1605` ; `0008` (`product_identified`) | Serveur (0008, à la signature) |
| 53 | L'identifiant d'une nouvelle fiche est sa réf., suffixée `-2`, `-3`… si cet identifiant est déjà pris. Une fiche existante n'est jamais écrasée. | `store.ts:1519-1523` | Écran seulement |
| 54 | Le fournisseur ne modifie jamais `ref`, `ean`, `brandId` ni `supplierId` d'un produit. | `0003` ; `0008:225-231` | Serveur (0003, 0008) |
| 55 | Seuls le Pilote, la Direction et l'Acheteur modifient une fiche produit. | `store.ts:5225`, `store.ts:807-808` | Écran seulement (le serveur laisse toute l'équipe écrire) |
| 56 | Un produit est « développé » dans trois cas : développement forcé, étape ≥ « Lancement », ou pack validé avec une proforma signée. | `store.ts:4923-4940` | Écran seulement |
| 57 | Pour dupliquer un produit, il faut une nouvelle réf. et un EAN valide, tous deux inédits. | `store.ts:1132-1137` | Écran seulement |

## G. Classification (voir l'audit, section 7)

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 58 ★ | **La classification est conservée telle qu'importée.** Elle forme une arborescence rayon › famille › sous-famille › sous-sous-famille. La clé d'un nœud est `classKey` = niveaux joints par « ` › ` » (U+203A entouré d'espaces). Le code TCI est rangé dans `classCodes[clé]`. Les sous-sous-familles sont dans `classLeaves["R › F › SF"]`. | `store.ts:5089-5110` ; `types.ts:998-1003` ; `classTreeImport.ts` | Écran seulement |
| 59 | Le produit porte sa classification **sous forme de libellés**. Son code se déduit de l'arbre en prenant le niveau le plus fin renseigné. | `PriceGrid.tsx:365` | Écran seulement |
| 60 | Les valeurs proposées pour un niveau viennent de l'arbre et des valeurs déjà utilisées par les produits de ce parent. Elles sont dédoublonnées sans tenir compte de la casse et triées en français. | `store.ts:5114-5132` | Écran seulement |
| 61 | Quand on change un niveau, les niveaux inférieurs devenus incompatibles sont effacés. | `ProductInfoView.tsx:441-449` ; `ProductEdit.tsx` | Écran seulement |
| 62 | Toute nouvelle valeur saisie sur une fiche **enrichit l'arbre**, sans lui attribuer de code. | `store.ts:3850-3913`, `store.ts:5091-5110` | Écran seulement |
| 63 | **Import d'arborescence.** Deux formats sont acceptés : un tableau avec les colonnes Rayon, Famille, Sous-famille, Sous-sous-famille et les codes correspondants, ou une liste indentée par codes `2501`, `2501.01`, `2501.01.01`, `2501.01.01.01`. L'import **remplace** l'arbre, les codes et les feuilles, après confirmation. Les rayons du fichier passent en tête de liste. Les anciens rayons importés sont retirés s'ils ne servent plus. **Les fiches produit restent inchangées.** | `classTreeImport.ts:22-114` ; `store.ts:3993-4001` ; `ClassTreeBox.tsx:24-44` | Écran seulement |
| 64 | Un nœud utilisé par au moins un produit **ne peut pas être retiré**. | `ClassTreeBox.tsx:47-60` | Écran seulement |
| 65 | Renommer une valeur de liste la renomme sur toutes les fiches. Si la nouvelle valeur existe déjà, sans tenir compte de la casse, les deux sont fusionnées. | `store.ts:4018-4031` | Écran seulement |
| 66 | Seuls le Pilote, la Direction et l'Acheteur modifient la classification et les listes. | `store.ts:809`, `store.ts:855-861` | Écran seulement |
| 67 | **Classification par IA.** L'IA propose uniquement des valeurs existantes. Sa proposition est revérifiée contre les options, puis appliquée d'office seulement si la famille du produit est vide. | `api/recherche-ia.ts` ; `aiResearch.ts:44-52` ; `store.ts:2536-2549` | Serveur partiel (api : consigne au modèle) ; validation à l'écran |
| 68 | **Matrice de référencement.** `CL01` = `"<code> – <libellé>"` choisi dans `MATRIX_ARBO` (845 entrées, rayons 2501 à 2515). `CL02`, `CL03` et `CL04` (rayon, famille, sous-famille) sont calculés à partir du préfixe de code. | `matrix.ts:203-204`, `matrix.ts:245-250` ; `matrixData.ts` | Écran seulement |
| 69 | La liste des valeurs disponibles combine les Paramètres (ou les valeurs par défaut) et toutes les valeurs déjà utilisées. | `store.ts:5134-5140` | Écran seulement |

## H. Design, packs et développement

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 70 ★ | **Circuit de validation d'un pack : Direction, puis Moinard (étape désactivée par `MOINARD_OFF = true`), puis Fournisseur.** Chaque étape est validée par le valideur de cette étape, et le Pilote arbitre. L'étape fournisseur revient au fournisseur du produit, après l'envoi du pack. L'envoi au fournisseur est automatique. | `types.ts:109` ; `permissions.ts:117-130` ; `store.ts:736-743`, `store.ts:3186-3255` | Écran seulement |
| 71 | La validation « légale » remplace Moinard. Elle demande le droit `pack.legal` et se fait de deux façons : contrôle IA conforme, ou forçage. | `store.ts:750-754`, `store.ts:1458` | Écran seulement |
| 72 | Refuser un pack demande `pack.reject`. Le fournisseur ne refuse qu'à son étape, et seulement après l'envoi. Un refus renvoie le circuit à la Direction, avec motif et version. | `store.ts:755-761`, `store.ts:3186-3255` ; `PackDecision.tsx:9` | Écran seulement |
| 73 | Un pack est terminé quand toutes ses validations sont faites, **display compris**. | `store.ts:5416-5437` | Écran seulement |
| 74 | La création d'images de coloris s'arrête après **3 essais**. | `store.ts:4329` | Écran seulement |
| 75 | Seul un designer connu (`designerName`) peut recevoir l'affectation d'un pack. Réaffecter un pack demande `pack.assign`. | `store.ts:5321` ; `permissions.ts` | Écran seulement |

## I. Logistique, conteneurs et booking

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 76 ★ | **Capacités : 40HC = 69 m³, 40' = 59 m³, 20' = 28 m³.** Charge utile : 26 500, 26 700 et 21 700 kg. **Le CBM d'une ligne vaut (qté / PCB) × CBM carton.** | `types.ts:927` ; `store.ts:5447`, `store.ts:5370` | Écran seulement |
| 77 | Un identifiant de conteneur prévisionnel suit le format `PLAN-NNN`, ou `PLAN-<CODE>-NNN` s'il est créé par un fournisseur. | `store.ts:2183` | Écran seulement |
| 78 | Un **n° de conteneur** comporte **4 lettres suivies de 7 chiffres**, par exemple MSKU1234567. | `store.ts:1348-1355`, `store.ts:1384-1390` | Écran seulement |
| 79 | Un n° de booking ne dépasse pas 40 caractères et n'est jamais saisi par le fournisseur. | `store.ts:1356-1361` | Écran seulement |
| 80 | Affecter une quantité à un conteneur ouvert demande `logistics.plan`. Pour un conteneur booké, parti ou arrivé, il faut `logistics.correct`. Le fournisseur n'agit que sur ses conteneurs ouverts. Une quantité modifiée doit être un entier > 0 sans dépasser le maximum affectable. | `store.ts:958-967`, `store.ts:5563` | Écran seulement (l'action `allocate` n'est pas plafonnée) |
| 81 | Un conteneur n'est supprimable que s'il est `a_booker` ou `booking_demande`, sans n° de booking et avec un plan non validé. Ses quantités redeviennent alors à affecter. | `store.ts:951-957` | Serveur partiel (0003 pour le fournisseur) |
| 82 | Une **demande de booking** porte sur une proforma `en_dev` ou `en_production`, sans booking en cours, et compte au moins un conteneur. Elle demande `logistics.booking` ou `logistics.plan`. | `store.ts:978-982`, `store.ts:2403` | Serveur partiel (0009 : droit à la création) |
| 83 ★ | Le fournisseur ne prend le booking en compte **que s'il y a un plan**, c'est-à-dire au moins un conteneur ouvert chargé. Si la marchandise est prête dans **moins de 21 jours**, JONAS doit valider avant que le transitaire puisse proposer. | `store.ts:988-994`, `store.ts:2395-2397`, `store.ts:3376-3410`, `store.ts:1288-1300` | Écran seulement |
| 84 ★ | La proposition du transitaire doit être **acceptée par le fournisseur ET par JONAS**. Alors seulement, les conteneurs passent « booké » et la date de chargement est validée. Un refus exige un motif. | `store.ts:1268-1279`, `store.ts:3498-3564` | Écran seulement |
| 85 | **Date de chargement.** JONAS la propose sur un conteneur `a_booker`. Le fournisseur la confirme ou en donne une autre. Si sa nouvelle date tombe à moins de 21 jours, JONAS doit la valider. | `store.ts:1306-1314`, `store.ts:2448-2510` | Écran seulement |
| 86 | Une demande de conteneur à la compagnie demande trois conditions : le droit `logistics.booking`, une **date de chargement validée** et un conteneur qui ne soit **pas une vente FOB**. | `store.ts:1315-1320` | Écran seulement |
| 87 | Le départ n'est possible que pour un conteneur booké. Le transitaire confirme d'abord (`fwdConfirm`), puis déclare le départ. | `store.ts:1377-1383` | Écran seulement |
| 88 | À la **réception**, le stock du produit dans l'entrepôt augmente de la quantité reçue. Un rattrapage « arrivé » (`forceArrived`) ne fait pas bouger le stock. | `store.ts:3658`, `store.ts:3754` | Écran seulement |
| 89 | On ne fusionne que deux conteneurs du même fournisseur. | `store.ts:1391-1396` | Écran seulement |
| 90 | Le transitaire voit et traite seulement ses conteneurs (bookés, en transit ou arrivés). Il doit fournir trois documents : `BL.pdf`, `Invoice.pdf` et `Packing List.xlsx`. | `store.ts:1432` ; `src/forwarder/fwd.ts` | Serveur partiel (RLS 0013 en lecture et écriture, sans garde par champ) |
| 91 | Le plan de chargement est validé par la logistique (`logistics.plan`) ou accepté tel quel par le fournisseur. Toute modification du plan le dévalide. | `store.ts:1301-1305`, `store.ts:1325-1328`, `store.ts:3256-3265` | Écran seulement |
| 92 | Une vente FOB : le client gère le transport, il n'y a pas de booking chez un transitaire JONAS, et seul qui voit les prix accède au document FOB. | `store.ts:1315-1324` | Écran seulement |

## J. Offres de prix (quotations)

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 93 | Une demande de prix concerne un fournisseur connu et porte une désignation. Une offre spontanée a un prix > 0. Une réponse ou une contre-offre a aussi un prix > 0. | `store.ts:1101-1124` | Écran seulement |
| 94 | Accepter une offre exige le statut `en_attente`, un prix > 0 et une quantité > 0. Si le produit et le fournisseur sont les mêmes, la fiche est mise à jour. Sinon, une nouvelle fiche est créée avec une réf. inédite, puis mise au panier. | `store.ts:1125-1131` | Écran seulement |
| 95 | Le fournisseur n'accepte pas d'offre et ne modifie pas une offre close. Les champs `supplierId`, `kind`, `origin`, `productId` et `sourceProductId` lui sont verrouillés. | `0005` ; `0008:207-231` | Serveur (0005, 0008) |
| 96 | Une offre acceptée ne se supprime pas. | `store.ts:1144-1147` | Écran seulement |

## K. Accès, comptes et journal

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 97 ★ | **Cloisonnement du fournisseur.** Il lit et écrit uniquement ses propres fiche fournisseur, produits, proformas et conteneurs. Il ne supprime rien, sauf ses conteneurs non bookés sans n° de booking. Sur sa fiche, il ne modifie que le logo. | `0001`, `0003`, `0004`, `0005`, `0013:201`, `0013:216` | Serveur (RLS et déclencheurs) |
| 98 | Un compte fournisseur est créé par le Pilote ou la Direction, pour un fournisseur existant. Son identifiant sans « @ » devient `<identifiant>@portail.jonas-france.com`. | `supabase/functions/acces-fournisseur/index.ts` | Serveur (Edge) |
| 99 | Les comptes d'équipe sont gérés par le Pilote ou la Direction. La Direction ne crée pas de Pilote et ne touche à aucun compte Pilote. Personne ne modifie son propre compte. Un mot de passe compte de 10 à 72 caractères. | `supabase/functions/acces-equipe/index.ts` | Serveur (Edge) |
| 100 | Pour changer le rôle, les droits, l'activité, le fournisseur, le transitaire ou l'étape de validation d'un utilisateur, il faut `users.manage`. | `0009:136-144` ; `0011` | Serveur (0009, 0011) |
| 101 | **Accès temporaire.** Il vaut jusqu'à la date incluse, à l'heure de Paris, et ne concerne ni les fournisseurs ni les transitaires. Personne ne se l'accorde à soi-même. Seul le Pilote accorde un accès Pilote. | `store.ts:128`, `store.ts:1067-1075` ; `0012` | Serveur (0012) |
| 102 | Le **journal** n'accepte que des ajouts : il est impossible de le modifier ou de le supprimer. Côté navigateur, il est limité à 3 000 entrées. | `0002`, `0005` ; `store.ts:4325` | Serveur (0002, 0005) |
| 103 | Les fonctions IA et d'envoi de mail sont réservées aux membres actifs. Le transitaire est refusé. Le fournisseur n'a accès qu'à `lire-proforma` et `traduire`. Les destinataires d'un mail fournisseur sont lus en base, jamais fournis par le navigateur. | `api/_membre.ts` ; `api/envoi-mail.ts` | Serveur (api) |
| 104 | Un fichier n'est accessible que dans son périmètre : `suppliers/<id>/` pour le fournisseur, `forwarders/<slug>/` pour le transitaire, tout pour l'équipe. Seule l'équipe supprime des fichiers. | `0002` | Serveur (0002) |

## L. Conformité et PPWR

| N° | Règle | Source | Contrôle |
|---|---|---|---|
| 105 | **Échéances du règlement (UE) 2025/40.** Au 12/08/2026 : substances, documentation, déclaration UE et identification. Au 12/08/2028 : étiquette harmonisée. Au 01/01/2030 : recyclabilité, contenu recyclé, minimisation, espace vide et formats interdits. | `src/lib/ppwr.ts:128-150` | Écran seulement |
| 106 | **Seuils PPWR.** Plomb + cadmium + mercure + chrome VI ≤ 100 mg/kg. Espace vide ≤ 50 %. Classes de recyclabilité : A ≥ 95, B ≥ 80, C ≥ 70, D ≥ 50, E < 50. Contenu recyclé visé : 30 % pour le PET au contact alimentaire, 10 % pour les autres plastiques au contact alimentaire, 35 % sinon. | `src/lib/ppwr.ts:22, 43, 154, 173-312` | Écran seulement |
| 107 | Données PPWR saisies : poids < 10⁶ g, part recyclée entre 0 et 100 %, espace vide entre 0 et 100 %, métaux lourds ≥ 0. | `store.ts:817-824` | Écran seulement |

---

## Les 10 règles les plus critiques (★)

1. **N° 14.** Une commande signée ou confirmée a ses **prix et quantités figés**. Serveur (0007, 0008).
2. **N° 9 et 10.** **Contrôles bloquants de signature.** Les lignes doivent correspondre à la PI, aucun prix ni quantité ne peut être nul et chaque produit doit être identifié. Le forçage est réservé à la Direction, avec un motif d'au moins 5 caractères. Serveur (0008).
3. **N° 15.** Toute modification après signature passe par une **demande ou un avenant accepté par l'autre partie**. Serveur partiel (0008).
4. **N° 16.** Une commande engagée ne se supprime pas : **elle s'annule avec un motif**. Serveur (0008, 0009).
5. **N° 38.** **Les prix sont réservés à `finance.view`.** Serveur (0013).
6. **N° 97.** **Cloisonnement du fournisseur.** Il n'a accès qu'à ses données, ne signe jamais et ne touche à aucun paiement. Serveur (RLS et déclencheurs).
7. **N° 33 et 30.** **Les paiements relèvent de `finance.pay`.** Acompte dû à signature + 7 jours. Solde dû par conteneur, au départ (BL) + délai. Le droit est vérifié par le serveur (0009), les calculs seulement à l'écran.
8. **N° 25 et 27.** **Expédition partielle.** Le reliquat prend l'identifiant `<racine>-<partie>` et l'acompte est réparti au prorata. Vérifié surtout à l'écran.
9. **N° 83 et 84.** **Booking.** Il faut un plan. Si la marchandise est prête dans moins de 21 jours, JONAS valide d'abord. La proposition doit être acceptée par le fournisseur et par JONAS. Écran seulement.
10. **N° 70, 76 et 58.**
    - Circuit pack : Direction, puis Moinard (désactivé), puis Fournisseur.
    - Quantités arrondies au colis, CBM = (qté / PCB) × CBM carton, 40HC = 69 m³.
    - **Classification conservée à l'identique** : libellés, clés « R › F › SF › SSF » et codes TCI.

    Ces trois règles ne sont vérifiées qu'à l'écran.
