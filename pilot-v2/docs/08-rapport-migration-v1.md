# 08 — Rapport de migration des données Pilot V1 → Pilot V2

> Version publiable du rapport : chiffres agrégés et anomalies par référence article, n° de commande ou n° de conteneur.
> Aucun prix, montant, e-mail ni nom de personne. Le rapport complet (JSON + Markdown) est conservé hors du dépôt, avec la sauvegarde V1.

- Outil : `migration-v1-vers-v2 1.0.0` — exécuté le 2026-12-20 à 23:31:57 UTC
- Base cible : PGlite en mémoire (répétition à blanc : rien n’est conservé)
- Source : sauvegarde V1, 10 220 documents (brands 59, containers 192, journal 7 830, private 963, products 929, proformas 185, settings 1, suppliers 43, users 18), 14 comptes, manifeste de 5 008 fichiers
- Exécution : une seule transaction (tout ou rien) ; idempotente (clés V1 : `v1_id`, codes, e-mails, clés de stockage, clés du journal) ; aucune donnée corrigée, les écarts sont signalés ci-dessous.
- Schéma V2 appliqué avant la reprise : 001_socle, 002_pim_fournisseurs, 003_dam_ged, 004_achats_supply, 005_collaboration, 006_fonctions, 007_parametres

## Correspondances V1 → V2

| Collection V1 | Tables V2 | Clé de reprise (idempotence) |
| --- | --- | --- |
| settings (classTree, classCodes, classLeaves, lists) | classification_nodes, classification_lists (importClassificationV1 + verifyClassification) | chemin V1 (path) |
| settings (fx, landed, company…) | non écrits en base : consignés dans le rapport (emplacements proposés § 8) | — |
| private | fusionné avec le document « collection:id » avant reprise (la donnée réservée fait foi) | — |
| brands | brands (code = id V1, signature → description) | v1_id / code |
| suppliers | suppliers, supplier_contacts, organizations (fournisseur), logo → DAM | v1_id / code |
| containers.forwarder | forwarders, organizations (transitaire) ; « Vente FOB » exclu | code |
| users + members | users (INACTIFS), user_roles (rôle proposé) ; aucun secret | e-mail |
| products (hors offres) | products, product_suppliers, packaging_levels, product_prices, translations, files + media_assets / media_versions / media_links | v1_id ; clé de stockage des fichiers |
| products (kind « quotation ») | offers | v1_id |
| proformas | purchase_orders, order_lines, payments (payés uniquement), documents GED (versions de la proforma) | v1_id / code |
| containers | containers, container_orders, container_lines (affectations), documents GED (BL, factures…) | v1_id / code |
| journal + historiques | audit_log (« v1.journal », « v1.historique »), texte conservé | clé V1 dans changes.v1_cle |

## 1. Comptes avant / après

| Objet | V1 (avant) | Insérés | Déjà présents | Non repris | Total V2 (après) |
| --- | --- | --- | --- | --- | --- |
| Classification : nœuds (rayon › famille › sous-famille › sous-sous-famille) | 1 124 | 1 124 | 0 | 0 | 1 124 |
| Fichiers (clés de stockage V1) | 3 561 | 3 451 | 0 | 110 | 3 451 |
| Médias DAM (photos, logos) | 3 217 | 3 217 | 0 | 0 | 3 217 |
| Documents GED (proformas, BL, factures…) | 341 | 230 | 0 | 111 | 230 |
| Marques | 59 | 59 | 0 | 0 | 59 |
| Fournisseurs | 43 | 43 | 0 | 0 | 43 |
| Contacts fournisseurs | 17 | 17 | 0 | 0 | 17 |
| Organisations « fournisseur » | 43 | 43 | 0 | 0 | 43 |
| Transitaires | 2 | 2 | 0 | 0 | 2 |
| Comptes utilisateurs (inactifs) | 17 | 17 | 0 | 0 | 17 |
| Articles | 922 | 922 | 0 | 0 | 922 |
| Liens article ↔ fournisseur | 922 | 922 | 0 | 0 | 922 |
| Conditionnements (carton master, unité) | 1 766 | 1 766 | 0 | 0 | 1 766 |
| Désignations traduites (packs) | 1 032 | 1 032 | 0 | 0 | 1 032 |
| Offres de prix | 7 | 7 | 0 | 0 | 7 |
| Commandes (proformas) | 185 | 185 | 0 | 0 | 185 |
| Lignes de commande | 1 034 | 1 034 | 0 | 0 | 1 034 |
| Paiements (réellement payés) | 71 | 71 | 0 | 0 | 71 |
| Prix d’achat (historique) | 1 691 | 1 548 | 83 | 60 | 1 548 |
| Conteneurs | 192 | 192 | 0 | 0 | 192 |
| Liens conteneur ↔ commande | 205 | 205 | 0 | 0 | 205 |
| Affectations conteneur ↔ ligne | 690 | 687 | 0 | 3 | 687 |
| Liens médias ↔ objets | 3 224 | 3 224 | 0 | 0 | 3 224 |
| Journal V1 → journal d’audit | 7 830 | 7 830 | 0 | 0 | 7 830 |
| Historiques (commandes, conteneurs, articles) → journal d’audit | 1 648 | 1 648 | 0 | 0 | 1 648 |

« Non repris » : objet V1 impossible à reprendre sans inventer de donnée (voir anomalies et § 9). Les fichiers sont comptés une fois par clé de stockage. Prix : « déjà présents » = prix en euros identiques au prix fournisseur déjà repris en EUR (non dupliqués), « non repris » = prix nuls.

## 2. Classification validée (V1 conservée à l’identique)

- Contrôle : **CONFORME** — 1 124 nœuds trouvés pour 1 124 attendus (libellés, parents et codes TCI identiques) ; 1 124 créés à cette exécution ; 182 valeurs de listes reprises.

Rattachement des articles (nœud existant le plus précis, jamais inventé) :

| Statut | Articles | Part | Traitement |
| --- | --- | --- | --- |
| complet | 884 | 95,9 % | Rattaché au nœud exact |
| partiel | 0 | 0,0 % | Rattaché au nœud existant le plus précis ; valeurs V1 conservées (v1_classification) |
| hors_arborescence | 38 | 4,1 % | Non rattaché (classification vide) ; valeurs V1 conservées |
| vide | 0 | 0,0 % | Non rattaché (aucune valeur en V1) |

### Articles à compléter (38)

| Référence | Statut | Rayon V1 | Famille V1 | Sous-famille V1 | Sous-sous-famille V1 | Nœud retenu |
| --- | --- | --- | --- | --- | --- | --- |
| 55260704A | hors_arborescence | Divers | — | — | — | — |
| ABL010 | hors_arborescence | Divers | — | — | — | — |
| ABL011 | hors_arborescence | Divers | — | — | — | — |
| AMP009 | hors_arborescence | Divers | — | — | — | — |
| AMP010 | hors_arborescence | Divers | — | — | — | — |
| AMP011 | hors_arborescence | Divers | — | — | — | — |
| BAF_FIX_PLV_PM | hors_arborescence | Divers | — | — | — | — |
| BAF_ROULETTES_GM | hors_arborescence | Divers | — | — | — | — |
| BAF_SEPARATEUR_GM | hors_arborescence | Divers | — | — | — | — |
| BAF_SEPARATEUR_PM | hors_arborescence | Divers | — | — | — | — |
| BU022 | hors_arborescence | Divers | — | — | — | — |
| BUZ006 | hors_arborescence | Divers | — | — | — | — |
| CPH043 | hors_arborescence | Divers | — | — | — | — |
| DSL010B | hors_arborescence | Divers | — | — | — | — |
| DSL010N | hors_arborescence | Divers | — | — | — | — |
| LAYAH098 | hors_arborescence | Divers | — | — | — | — |
| LAYAH205 | hors_arborescence | Divers | — | — | — | — |
| LAYAH206 | hors_arborescence | Divers | — | — | — | — |
| LAYAH207 | hors_arborescence | Divers | — | — | — | — |
| LAYAH208 | hors_arborescence | Divers | — | — | — | — |
| LAYAH210 | hors_arborescence | Divers | — | — | — | — |
| LAYAH211 | hors_arborescence | Divers | — | — | — | — |
| LAYAH212 | hors_arborescence | Divers | — | — | — | — |
| LAYAH213 | hors_arborescence | Divers | — | — | — | — |
| LAYAH214 | hors_arborescence | Divers | — | — | — | — |
| LAYAH215 | hors_arborescence | Divers | — | — | — | — |
| LAYAH216 | hors_arborescence | Divers | — | — | — | — |
| LAYAH217 | hors_arborescence | Divers | — | — | — | — |
| LAYAH218 | hors_arborescence | Divers | — | — | — | — |
| LAYAH219 | hors_arborescence | Divers | — | — | — | — |
| LAYAH220 | hors_arborescence | Divers | — | — | — | — |
| LAYAH227 | hors_arborescence | Divers | — | — | — | — |
| LIL113100033 | hors_arborescence | Divers | — | — | — | — |
| MS066 | hors_arborescence | Divers | — | — | — | — |
| MS068 | hors_arborescence | Divers | — | — | — | — |
| OUT053 | hors_arborescence | Divers | — | — | — | — |
| RF.MED.01 | hors_arborescence | Divers | — | — | — | — |
| RF.MTAH.01 | hors_arborescence | Divers | — | — | — | — |

## 3. Correspondances de statuts V1 → V2

**Articles** : développé → actif (664) ; non développé → developpement (258)

**Commandes** : en_transit → en_transit (73) ; en_production → en_production (58) ; booke → pret (32) ; en_dev → confirme (19) ; arrive → arrive (1) ; en_dev (annulée) → annule (1) ; a_signer → a_valider (1)

**Conteneurs** : a_booker → a_booker (29) ; arrive → arrive (2) ; booke → booke (68) ; en_transit → en_transit (84) ; booking_demande → a_booker (9)

**Offres de prix** : demande → attendue (2) ; acceptee → retenue (2) ; refusee → refusee (3)

## 4. Anomalies (signalées, non corrigées)

### 4.1 Doublons

- EAN en double : 0
- Références en double : 0
- N° de conteneur en double : 1
  - TLLU5924359 : PLAN-165, PLAN-230

### 4.2 Codes EAN

- EAN invalides (contrôle GS1) : 0
- Articles sans EAN : 5 — BUCKETPKF001, DIVERS55, FOB_CUI376, PROV-NINGBOHOME-MXT99ITQ0, PROV-NINGBOHOME-MXT99ITU1

### 4.3 Lignes de commande orphelines

_Aucun._

### 4.4 Affectations de conteneur orphelines

| Conteneur | Commande | Article V1 | Motif |
| --- | --- | --- | --- |
| PLAN-056 | PF-2026-0031 | CM021 | Aucune ligne de cette commande pour cet article : affectation non reprise. |
| PLAN-057 | PF-2026-0031 | CM021 | Aucune ligne de cette commande pour cet article : affectation non reprise. |
| PLAN-058 | PF-2026-0031 | CM021 | Aucune ligne de cette commande pour cet article : affectation non reprise. |

### 4.5 Fournisseurs manquants

_Aucun._

### 4.6 Fichiers absents du stockage V1

128 références vers 110 fichiers distincts, présentes en V1 mais absentes du manifeste du stockage (non reprises).

- article BU006 : 1 fichier(s)
- article CD036 : 1 fichier(s)
- article CPH043 : 1 fichier(s)
- article DF138 : 1 fichier(s)
- article DSL004 : 1 fichier(s)
- article DSL049 : 1 fichier(s)
- article DSL051 : 1 fichier(s)
- article DSL052 : 1 fichier(s)
- article LAYAH084 : 1 fichier(s)
- article LAYAH090 : 1 fichier(s)
- article LAYAH093 : 1 fichier(s)
- article LAYAH095 : 1 fichier(s)
- article LAYAH107 : 1 fichier(s)
- article MG071 : 1 fichier(s)
- article NET271 : 1 fichier(s)
- article RAN0080 : 1 fichier(s)
- article VO021 : 1 fichier(s)
- commande 1000051550 : 1 fichier(s)
- commande 1000051551 : 1 fichier(s)
- commande 1000051552 : 1 fichier(s)
- commande 1000051553 : 1 fichier(s)
- commande 1000051554 : 1 fichier(s)
- conteneur PLAN-074 : 3 fichier(s)
- conteneur PLAN-075 : 3 fichier(s)
- conteneur PLAN-092 : 3 fichier(s)
- conteneur PLAN-093 : 3 fichier(s)
- conteneur PLAN-094 : 3 fichier(s)
- conteneur PLAN-095 : 3 fichier(s)
- conteneur PLAN-096 : 3 fichier(s)
- conteneur PLAN-097 : 3 fichier(s)
- conteneur PLAN-131 : 3 fichier(s)
- conteneur PLAN-132 : 3 fichier(s)
- conteneur PLAN-162 : 2 fichier(s)
- conteneur PLAN-176 : 2 fichier(s)
- conteneur PLAN-177 : 3 fichier(s)
- conteneur PLAN-178 : 3 fichier(s)
- conteneur PLAN-179 : 4 fichier(s)
- conteneur PLAN-180 : 3 fichier(s)
- conteneur PLAN-181 : 2 fichier(s)
- conteneur PLAN-182 : 1 fichier(s)
- conteneur PLAN-183 : 1 fichier(s)
- conteneur PLAN-184 : 3 fichier(s)
- conteneur PLAN-185 : 3 fichier(s)
- conteneur PLAN-186 : 3 fichier(s)
- conteneur PLAN-187 : 4 fichier(s)
- conteneur PLAN-190 : 1 fichier(s)
- conteneur PLAN-191 : 3 fichier(s)
- conteneur PLAN-192 : 3 fichier(s)
- conteneur PLAN-194 : 1 fichier(s)
- conteneur PLAN-195 : 1 fichier(s)
- conteneur PLAN-196 : 1 fichier(s)
- conteneur PLAN-197 : 1 fichier(s)
- conteneur PLAN-198 : 1 fichier(s)
- conteneur PLAN-200 : 3 fichier(s)
- conteneur PLAN-201 : 3 fichier(s)
- conteneur PLAN-202 : 3 fichier(s)
- conteneur PLAN-206 : 1 fichier(s)
- conteneur PLAN-207 : 1 fichier(s)
- conteneur PLAN-208 : 3 fichier(s)
- conteneur PLAN-209 : 5 fichier(s)
- conteneur PLAN-210 : 3 fichier(s)
- conteneur PLAN-216 : 1 fichier(s)
- conteneur PLAN-217 : 3 fichier(s)
- conteneur PLAN-223 : 3 fichier(s)
- conteneur PLAN-224 : 1 fichier(s)

### 4.7 Autres anomalies

| Type | Objet | Clé | Détail |
| --- | --- | --- | --- |
| offre_article_inconnu | offre | Q-MX0K06WK-1 | Article créé à l’acceptation (« JO-N065 ») absent des articles V1. |
| paiement_montant_nul | commande | 1000051350 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051434 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051530 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051531 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051546 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051612 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051615 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051616 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051617 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051619 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051621 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051679 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051683 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | 1000051721 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| paiement_montant_nul | commande | PF-2026-0001 | Acompte marqué payé en V1 mais montant calculé nul : aucun paiement créé. |
| conteneur_sans_commande | conteneur | PLAN-068 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-095 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-131 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-132 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-133 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-138 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-139 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-140 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-141 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-142 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-143 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-144 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-145 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-146 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-147 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-148 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-149 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-161 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-166 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-172 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-173 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-174 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-226 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-227 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |
| conteneur_sans_commande | conteneur | PLAN-228 | Aucune affectation en V1 : le conteneur n’est rattaché à aucune commande (son fournisseur V1 n’a pas de colonne en V2). |

Anomalies sur des fournisseurs, comptes, marques ou le journal (détail dans le rapport complet) : pays_non_reconnu (fournisseur) : 6, format_date_non_standard (journal) : 1.

## 5. Comptes utilisateurs et rôles proposés

Tous les comptes sont créés **inactifs** (activation par l’administrateur), sans mot de passe ni jeton ; la connexion V2 passe par Google Workspace. Les rôles ci-dessous sont des **propositions à valider par la direction**.

| Rôle V1 | Rôle V2 proposé | Comptes | Créés (inactifs) | Statut | Justification |
| --- | --- | --- | --- | --- | --- |
| direction | direction_generale | 2 | 2 | à valider par la direction | Direction V1 (signature des proformas, validation Direction des packs) → Direction générale. |
| acheteur | acheteur | 2 | 2 | à valider par la direction | Même rôle en V2. |
| finance | finance | 1 | 1 | à valider par la direction | Même rôle en V2. |
| designer | designer | 3 | 3 | à valider par la direction | Même rôle en V2. |
| logistique | logistique | 1 | 1 | à valider par la direction | Même rôle en V2. |
| validateur | reglementaire | 1 | 1 | à valider par la direction | Valideur V1 de l'étape « partie légale » du pack → Réglementaire (étape « mentions » du circuit BAT V2). |
| fournisseur | fournisseur | 6 | 6 | à valider par la direction | Même rôle en V2. |
| pilote | direction_achats | 1 | 1 | à valider par la direction | Pilote V1 = administrateur avec accès complet. En V2, l'administration passe par un compte d'administration distinct (à créer séparément) : rôle de travail proposé « Direction achats ». |

## 6. Prix et paiements (nombres uniquement)

- Prix d’achat repris : 815 en devise fournisseur (« paSupplier », source précisée), 733 en euros (« pa ») ; 83 prix en euros identiques au prix fournisseur en EUR non dupliqués ; 60 prix nuls non repris.
- Paiements créés (uniquement ce qui est réellement payé) : 70 acomptes, 1 soldes, 0 règlements détaillés ; 71 montants recalculés (pourcentage × total des lignes V1) ; 71 sans date de paiement (non enregistrée en V1) ; 15 ignorés (montant nul).

## 7. Données réservées (collection « private ») fusionnées

- 963 documents réservés, 963 fusionnés avec leur document d’origine avant reprise ; 0 sans document d’origine ; 0 champs présents des deux côtés (la donnée réservée fait foi).

## 8. Paramètres V1 non repris en base (consignés ici)

| Paramètre | Emplacement V2 proposé (à valider) |
| --- | --- |
| fx | Table app_settings, clé « fx » (format V2 { rates }) : sens et date des taux V1 à confirmer par la finance, puis saisie dans l’écran Paramètres. |
| landed | Paramètres de prix de revient (fret par type de conteneur, frais d’approche, taux de remplissage) : table app_settings, clé « landed », après validation finance. |
| company | Entité juridique JONAS_FR (legal_entities : n° TVA, adresse, ville, préfixe GS1) — à appliquer après validation. |
| capacity | Capacité des designers : paramètres du planning design (table app_settings, clé « capacity »). |
| driveClientId | Configuration non secrète de l’intégration Google Drive (integrations.config). |
| defaultCapacity | Capacité par défaut des designers : paramètres du planning design (table app_settings, clé « defaultCapacity »). |

## 9. Données non migrées et pourquoi

| Donnée | Nombre | Raison | Proposition |
| --- | --- | --- | --- |
| Paniers fournisseurs (documents « CART-… » de la collection users) | 1 | Ce ne sont pas des comptes ; pas de table de panier en V2. | Repartir des besoins en cours dans un projet de sourcing. |
| Articles : circuit display (présentoir) | 2 | Même circuit que le pack. | Projet design de type « display ». |
| Articles : matrice de référencement (codes ID01, CS03…) | 823 | Aucune définition d'attribut V2 n'existe encore pour ces codes. | Créer les définitions d’attributs puis reprendre les valeurs (attribute_values). |
| Articles : recherches IA (douane, normes) — données réservées | 766 | Propositions IA non validées : la V2 ne stocke pas de proposition IA sur la fiche. | Conserver dans la sauvegarde ; relancer l’assistant IA V2 si besoin. |
| Articles : grilles tarifaires (PR arrivage, PVP, coefs, grilles ERP) — données réservées | 19 | Pas de structure V2 équivalente (coefs, surcharges, grilles ERP). | Table de grilles tarifaires ou prix « revient_prev » / « pvc » après validation finance. |
| Articles : avis d’étiquetage IA | 6 | Proposition IA non validée. | — |
| Articles : conseil marketing IA (coloris, assortiment) | 3 | Proposition IA non validée. | — |
| Articles : contrôle IA du pack | 1 | Lié au circuit packaging V1. | — |
| Articles : état de création des visuels IA | 399 | État technique d’un traitement V1 (les visuels produits sont repris comme photos). | — |
| Articles : stock par site | 922 | Donnée de l’ERP TCI (lecture), non stockée en V2. | — |
| Articles : discussion JONAS ↔ fournisseur | 6 | Les commentaires V2 exigent un auteur (compte V2) ; les messages V1 ne portent qu’un nom. | Reprise après activation des comptes (rapprochement des auteurs). |
| Articles : écarts à reporter dans l’ERP | 50 | Tâche ponctuelle V1 sans équivalent. | Créer des tâches « mettre à jour l’ERP » si toujours d’actualité. |
| Articles : conformité (DUE-C, FDS, RDUE) | 1 | Dossier documentaire V2 à reconstituer à partir des documents. | — |
| Articles : conformité PPWR de l’emballage | 2 | Pas de structure V2 équivalente. | — |
| Articles : codes (réf., EAN) en attente d’attribution | 1 | État transitoire du portail fournisseur V1. | — |
| Articles : marque « push urgent » | 2 | Pas de champ V2. | Favori ou tâche prioritaire. |
| Articles : échéance de développement et prochaine action | 922 | Pas de champ V2 (pilotage par tâches). | — |
| Articles : étiquette « Importé » (origine du fichier) | 472 | Information de traçabilité V1 ; l’origine reste dans la sauvegarde. | — |
| Articles : proforma d’origine | 719 | Retrouvable par les lignes de commande. | — |
| Commandes : lignes annulées avant signature | 1 | Pas de notion de ligne annulée en V2 (elles ne font pas partie de la commande). | — |
| Commandes : demande de booking (propositions, relances) | 1 | Le booking V2 est porté par le conteneur. | — |
| Commandes : étiquette « Importé » | 148 | Information de traçabilité V1. | — |
| Conteneurs : n° de scellé | 84 | Pas de colonne V2. | Ajouter containers.seal_no. |
| Conteneurs : nom donné par JONAS — données réservées | 114 | Pas de colonne V2. | Ajouter containers.label. |
| Conteneurs : client destinataire — données réservées | 5 | Pas de colonne V2. | Lien conteneur → client (table customers). |
| Conteneurs : référence client — données réservées | 34 | Pas de colonne V2. | — |
| Conteneurs : référence du conteneur chez le fournisseur | 1 | Pas de colonne V2. | — |
| Conteneurs : plan de chargement validé / demandé / proposé | 33 | Circuit du plan de chargement V1 sans équivalent. | — |
| Conteneurs : contenu contrôlé par JONAS | 1 | Pas de champ V2. | — |
| Conteneurs : date de réception entrepôt | 2 | La réception V2 suppose un contrôle ligne à ligne (absent en V1). | Créer les réceptions V2 correspondantes après contrôle. |
| Conteneurs : état du dédouanement | 2 | Seul « dédouané » a un statut V2 ; « en cours » n’en a pas. | — |
| Conteneurs : suivi du booking (relances, confirmation) | 3 | Pas de structure V2 équivalente. | — |
| Conteneurs : étiquette « Importé » | 166 | Information de traçabilité V1. | — |
| Fournisseurs : nom court | 43 | Pas de colonne V2. | — |
| Fournisseurs : langue des e-mails | 1 | Pas de colonne V2 (la langue est portée par les comptes). | — |
| Fournisseurs : audits usine (social, ISO 9001) | 1 | Les audits V2 sont des documents (GED) ou des usines. | Créer l’usine et déposer les certificats. |
| Fournisseurs : étiquette « Importé » | 12 | Information de traçabilité V1. | — |
| Utilisateurs : rôle temporaire | 1 | Droit temporaire : à redonner explicitement en V2 si encore utile. | Exception de droit avec date d’expiration. |
| Utilisateurs : droits en plus du rôle | 1 | Catalogue de droits différent en V2. | Exception de droit V2 équivalente, à décider. |
| Utilisateurs : identifiant de connexion V1 | 5 | La connexion V2 passe par Google Workspace : aucun identifiant ni mot de passe V1 n’est repris. | — |
| Offres : quantité envisagée | 7 | Pas de colonne dans offers. | Projet de sourcing (target_qty). |
| Offres : groupe de comparaison (même demande à plusieurs fournisseurs) | 5 | Pas de colonne dans offers. | Projet de sourcing commun. |
| Offres : photos | 7 | Les liens médias V2 n’acceptent pas le type « offre ». | — |
| Offres : motif de refus | 1 | Pas de colonne dans offers. | — |
| Articles : circuit packaging V1 (designer, validations Direction / partie légale / fournisseur, die cut) — 303 packs suivis dans le circuit, 619 marqués « pack existant » | 303 | Le circuit BAT V2 (projets design, demandes de validation) a d'autres étapes et exige des comptes actifs. Le designer est repris sur l'article quand il correspond à un compte. | Reprendre les packs suivis sous forme de projets design après activation des designers. |
| Articles : fichiers de l’espace pack (brief, die cut, versions, dossier créa, fiches qualité) | 1 911 | Liés au circuit packaging V1 (non repris) ; les fichiers restent dans le stockage V1 et la sauvegarde. | Les reprendre avec les projets design (GED / DAM). |
| Articles : volume du carton (CBM) sans dimensions | 326 | Les conditionnements V2 n’ont pas de colonne volume : sans dimensions, le CBM V1 est perdu. | Ajouter packaging_levels.volume_m3 (ou saisir les dimensions). |
| Conteneurs : nuance « booking demandé » | 9 | Pas de statut V2 équivalent : repris en « à booker » (la nuance est perdue). | Ajouter containers.v1_status ou un statut « booking_demande ». |
| Commandes : échéances de solde non payées | 184 | Seuls les paiements réellement payés sont repris (aucun paiement prévisionnel créé). | La finance planifie les soldes en V2 (statut « prévu »). |
| Comptes V1 : identifiants d’authentification (Supabase) | 14 | Connexion V2 par Google Workspace : aucun identifiant, mot de passe ni jeton V1 n’est repris. | — |
| Paramètres : fx | 1 | Valeur de référence à valider par l’entreprise avant saisie en V2 : consignée dans ce rapport, non écrite en base. | Table app_settings, clé « fx » (format V2 { rates }) : sens et date des taux V1 à confirmer par la finance, puis saisie dans l’écran Paramètres. |
| Paramètres : landed | 1 | Valeur de référence à valider par l’entreprise avant saisie en V2 : consignée dans ce rapport, non écrite en base. | Paramètres de prix de revient (fret par type de conteneur, frais d’approche, taux de remplissage) : table app_settings, clé « landed », après validation finance. |
| Paramètres : company | 1 | Valeur de référence à valider par l’entreprise avant saisie en V2 : consignée dans ce rapport, non écrite en base. | Entité juridique JONAS_FR (legal_entities : n° TVA, adresse, ville, préfixe GS1) — à appliquer après validation. |
| Paramètres : capacity | 1 | Valeur de référence à valider par l’entreprise avant saisie en V2 : consignée dans ce rapport, non écrite en base. | Capacité des designers : paramètres du planning design (table app_settings, clé « capacity »). |
| Paramètres : driveClientId | 1 | Valeur de référence à valider par l’entreprise avant saisie en V2 : consignée dans ce rapport, non écrite en base. | Configuration non secrète de l’intégration Google Drive (integrations.config). |
| Paramètres : defaultCapacity | 1 | Valeur de référence à valider par l’entreprise avant saisie en V2 : consignée dans ce rapport, non écrite en base. | Capacité par défaut des designers : paramètres du planning design (table app_settings, clé « defaultCapacity »). |

## 10. Défauts du schéma V2 constatés (schéma non modifié)

| Table | Constat | Conséquence | Proposition |
| --- | --- | --- | --- |
| files | sha256 obligatoire ; le stockage V1 ne fournit qu’une empreinte MD5 (etag). | Empreinte provisoire « a-recalculer:md5=… » : le dédoublonnage par contenu et le contrôle d’intégrité ne sont pas possibles tant qu’elle n’est pas recalculée. | Recalculer le SHA-256 lors de la copie des fichiers vers OVH (traitement « jobs »), ou rendre sha256 facultatif jusqu’à la copie. |
| users | Pas de colonne v1_id. | Rapprochement V1 ↔ V2 par e-mail uniquement (une adresse changée en V1 créerait un second compte). | Ajouter users.v1_id (unique). |
| containers | Pas de colonnes v1_status, fournisseur, n° de scellé, nom JONAS, client, date de réception. | Nuance « booking demandé » perdue ; conteneurs sans affectation détachés de leur fournisseur ; scellés, noms et clients non repris. | Ajouter v1_status, supplier_id, seal_no, label, customer_id, received_on. |
| packaging_levels | Pas de colonne volume (m³). | Le CBM carton V1 est perdu quand les dimensions ne sont pas saisies. | Ajouter volume_m3. |
| offers | Pas de prix cible, quantité, note, origine ni groupe de comparaison ; liens médias sans type « offre ». | Ces informations des offres V1 ne sont pas reprises. | Colonnes target_price, qty, note, origin ; rattacher les offres groupées à un projet de sourcing. |
| purchase_orders | Pas de statut « booké ». | Commandes bookées reprises en « prêt » (v1_status conservé). | Valider la correspondance ou ajouter un statut « booke ». |
| brands | Pas de colonne signature (tagline) ; type de marque obligatoire inconnu en V1. | Signature V1 reprise dans « description » ; type « propre » par défaut du schéma. | Vérifier les marques sous licence. |
| suppliers | Pas de nom court ni de port de chargement. | Port repris dans « notes », nom court non repris. | Ajouter short_name et port_of_loading. |
| comments | author_id obligatoire. | Discussions V1 (auteur = nom) non reprises. | Reprise après activation des comptes, ou auteur « système » + nom d’origine. |

## 11. Décisions à valider par la direction

- [ ] Correspondance des rôles V1 → V2 (17 comptes, tous inactifs) : à valider par la direction avant activation.
- [ ] Commande V1 « booké » → V2 « prêt » (v1_status conservé).
- [ ] Conteneur V1 « booking demandé » → V2 « à booker ».
- [ ] Article V1 développé → « actif », sinon « développement » (étape V1 conservée dans dev_stage).
- [ ] Prix d’achat : deux prix « achat » par article (devise fournisseur et euros V1), datés de la proforma d’origine.
- [ ] Acomptes / soldes marqués payés en V1 : montants recalculés, date de paiement inconnue.
- [ ] Documents GED repris (proformas, BL, factures, packing lists) : statut « validé » (pas de circuit en V1), étiquette « reprise_v1 ».
- [ ] Incoterm : FOB quand il n’est pas saisi (règle V1).
- [ ] Pays des fournisseurs convertis en codes ISO (Chine → CN…) ; valeurs non reconnues laissées vides.
- [ ] Paramètres V1 (cours de change, prix de revient, société…) : non écrits en base ; emplacement V2 proposé (app_settings, legal_entities, integrations) à valider avant saisie.

## 12. Relance et retour arrière

- La V1 n’est jamais modifiée : elle reste la référence tant que la V2 n’est pas validée.
- La reprise est une transaction unique : en cas d’erreur, rien n’est écrit (message « Migration annulée »).
- Relancer la reprise sur la même base ne double rien : les objets déjà repris sont comptés « déjà présents » et ne sont pas modifiés ; seuls les nouveaux objets V1 sont ajoutés.
- Le rapport d’une relance refait les contrôles de données (classification, EAN, doublons, lignes et affectations orphelines) ; les anomalies d’écriture (statuts, paiements, documents…) ne concernent que les objets insérés lors de cette relance.
- Retour arrière sur une base PostgreSQL : restaurer la sauvegarde `pg_dump` prise juste avant la reprise (procédure de sauvegarde / restauration V2).
- Répétition à blanc (par défaut) : `npx tsx migration/v1-vers-v2.ts <docs.ndjson> <members.json> --manifeste <fichiers.json> --out <dossier hors dépôt>` (PGlite en mémoire, rien n’est conservé).
