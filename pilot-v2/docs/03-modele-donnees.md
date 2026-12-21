# Modèle de données de Jonas Pilot V2

Base PostgreSQL 16. Schéma défini par les migrations `db/migrations/001` à `007`, appliquées dans l'ordre, chacune dans une transaction, et tracées dans `schema_migrations`.

## 1. Domaines et tables

| Migration | Domaine | Tables principales |
|---|---|---|
| 001 socle | Organisations, comptes, droits, sécurité, journal, classification | `legal_entities`, `organizations` (Jonas, fournisseurs, transitaires…), `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `user_permission_overrides`, `user_scopes` (périmètres : marque, classification, fournisseur…), `auth_identities` (Google, mot de passe, TOTP), `sessions`, `login_attempts`, `audit_log`, `classification_nodes`, `classification_lists`, `reappro_types`, `warehouses` |
| 002 PIM et fournisseurs | Catalogue produit, marques, licences, fournisseurs, usines | `brands`, `licenses`, `suppliers`, `supplier_contacts`, `supplier_bank_accounts`, `factories`, `forwarders`, `customers`, `products` (parent / variantes), `product_suppliers`, `product_components`, `packaging_levels` (unité, inner, master, palette), `attribute_definitions`, `attribute_values`, `product_prices` (achat, revient, vente, PVC), `product_customers`, `translations`, `favorites`, `recent_views`, `saved_views` |
| 003 DAM et GED | Médias et documents | `files` (empreinte SHA-256, type réel, état antivirus), `file_renditions`, `media_assets`, `media_versions`, `media_links`, `document_types` (32 types), `documents`, `document_versions` (verrouillées), `document_links`, `document_access_log`, `document_requirements`, `validation_circuits`, `validation_requests`, `validation_decisions` |
| 004 achats et supply | Sourcing, commandes, paiements, production, qualité, transport, réception, litiges | `sourcing_projects`, `rfqs`, `offers`, `samples`, `purchase_orders`, `order_lines`, `payments`, `production_steps`, `inspections`, `containers`, `container_lines`, `container_orders`, `shipment_events`, `receptions`, `reception_lines`, `disputes` |
| 005 collaboration | Design, tâches, échanges | `design_projects`, `tasks`, `comments`, `notifications`, `workflow_rules`, `integrations`, `sync_log`, `jobs` |
| 006 fonctions | Règles en base | déclencheurs et fonctions (voir section 3) |
| 007 paramètres | Valeurs de référence | `app_settings` (taux de change de référence fixés par la Finance) |

## 2. Classification Jonas : conservée à l'identique

- Les 1 124 nœuds de la classification V1 (rayons, familles, sous-familles, sous-sous-familles) sont importés **avec leurs codes, libellés et parents d'origine** (`db/reference/classification-v1.json`).
- Le chemin complet garde le séparateur de la V1 : « › » (exemple : `CUISINE & ART DE LA TABLE › ART DE LA TABLE › Vaisselle`).
- Au démarrage, l'API compare la base à la référence (`verifyClassification`) et signale toute différence.
- La base **refuse** la suppression d'un nœud validé et toute modification de code, libellé ou parent sans accord explicite (déclencheur `classification_guard`).
- Les fiches produit sont reliées au nœud par identifiant (plus par égalité de libellé comme en V1).

## 3. Règles vérifiées par la base

| Règle | Où |
|---|---|
| Journal en ajout seul : aucune modification ni suppression | `audit_no_update` |
| Une version de document validée ne change plus | `document_versions_guard` |
| Classification V1 : pas de suppression, pas de modification sans accord | `classification_nodes_guard` |
| BAT : passage obligatoire par « À valider » ; un BAT validé ne revient pas en arrière | `design_projects_status_guard` |
| Commande validée : fournisseur et devise figés (avenant obligatoire) | `purchase_orders_guard` |
| Quantité expédiée ≤ quantité commandée + 10 % | `order_lines_guard` |
| Paiement : le valideur n'est pas le demandeur ; le confirmateur n'est pas le valideur | contraintes `check` de `payments` |
| Statuts : seules les valeurs prévues sont acceptées (commande, conteneur, paiement, inspection, litige…) | contraintes `check` |
| Quantités et montants positifs | contraintes `check` |
| Modification concurrente : `row_version` incrémenté à chaque écriture ; l'API refuse une écriture sur une version périmée (erreur 409) | `pilot_touch` |

## 4. Statuts

| Objet | Statuts |
|---|---|
| Commande fournisseur | brouillon, à valider, validée, envoyée, confirmée, en production, prête, chargée, en transit, arrivée, réceptionnée, clôturée, annulée |
| Conteneur | à planifier, à booker, booké, chargé, en transit, arrivé, dédouané, livré, réceptionné |
| Projet design | à créer, en cours, à valider, à corriger, validé, transmis au fournisseur… (voir `DESIGN_STATUS`) |
| Paiement | prévu, demandé, validé, payé, annulé |
| Étape de production | à venir, en cours, fait, en retard, bloqué, sans objet |

## 5. Écarts connus avec la V1 (issus de la reprise de données)

Le rapport `08-rapport-migration-v1.md` détaille les points suivants, **à trancher avec vous avant toute reprise réelle** :

1. La V1 stocke des empreintes MD5 ; la V2 exige SHA-256 : les fichiers devront être relus pour recalculer l'empreinte.
2. Pas de statut « booké » sur la commande V2 (il existe sur le conteneur) : 32 commandes V1 seraient reprises en « prête ».
3. Champs conteneur V1 sans équivalent : scellé, nom, client, statut V1 d'origine.
4. Volume (CBM) du colisage absent du modèle V2 : à ajouter.
5. Commentaires V1 sans auteur identifiable : la V2 exige un auteur.
6. Comptes V1 : chaque compte garde son rôle V1 (décision du 21/12/2026, 17 comptes).
