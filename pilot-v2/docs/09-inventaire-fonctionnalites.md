# Inventaire des fonctionnalités de la V2 Beta

État au 21/12/2026. Rien n'est marqué « fait » sans test automatique.

Légende :
- **Fait** : fonctionne de bout en bout (écran, API, base) et est couvert par un test.
- **Partiel** : utilisable, mais une partie manque (précisée).
- **Non fait** : absent de la V2 Beta.

Tests cités : `tests/api/*.test.ts` (API sur PostgreSQL) et `tests/e2e/beta.spec.ts` (écrans, sur l'aperçu).

## 1. Cockpit direction

| Fonction | État | Test |
|---|---|---|
| Indicateurs : achats engagés (convertis en €), commandes actives, marge prévisionnelle, paiements à 30 jours, chacun cliquable | Fait | droits, liens, e2e direction |
| Actions prioritaires : étapes de production en retard (une ligne par commande), design en retard, conteneurs non arrivés, litiges, documents expirés | Fait | droits (cockpit), liens |
| Montants dans une devise sans taux : non convertis et signalés (« non convertie(s) en € ») | Fait | droits |
| Production en cours, arrivages 45 jours, performance fournisseurs, activité de l'équipe, histogramme mensuel avec tableau des valeurs | Fait | e2e direction |
| Réservé : un profil sans « tableau de bord direction » reçoit « Mon espace » | Fait | droits (designer 403) |

## 2. Catalogue (PIM)

| Fonction | État | Test |
|---|---|---|
| Arborescence de la classification V1 à l'identique, compteurs, « À classer » | Fait | seed, migration |
| Recherche, filtres (statut, marque, fournisseur), tri, vue tableau et vue grille | Partiel : affichage vérifié (e2e catalogue), filtres non testés un par un | e2e catalogue |
| Création d'article : nœud de classification existant et actif obligatoire, dans le périmètre de la personne | Fait | pim |
| Modification en masse (statut, marque, acheteur, designer, classification) : tout ou rien, sans sortir du périmètre, tracée | Fait | pim |
| Périmètre : un acheteur limité à un rayon ne voit pas les autres (404) | Fait | droits |
| Import Excel en masse | **Non fait** | — |

## 3. Fiche article 360°

| Fonction | État | Test |
|---|---|---|
| En-tête : photo, EAN contrôlé, chemin de classification, complétude, prochaine échéance, suivi | Fait | e2e catalogue |
| Onglets : informations, variantes, médias, documents (checklist), design, conditionnements, fournisseurs et commandes, conformité, qualité, production, prix et marge, conteneurs, commentaires, historique | Fait | e2e catalogue, circuits |
| Prix de revient détaillé (fret au m³, approche, douane, antidumping) ; « Manquant » si une donnée manque | Fait | droits (finance) |
| Prix d'achat, revient et marge masqués sans droit (onglet absent) | Fait | droits, e2e designer |
| Modification concurrente refusée (409) avec rechargement proposé | Fait | circuits |
| Palette remplie par l'entrepôt : la Logistique modifie le niveau « palette » et rien d'autre ; fournisseur ni écriture ni lecture (V1 du 21/12/2026) | Fait | palette, e2e logistique |
| Ajout de composants, prix « client », champs licence / réappro / marchés modifiables | **Non fait** (lecture seule) | — |

## 4. Médiathèque (DAM)

| Fonction | État | Test |
|---|---|---|
| Grille, recherche, type, mots-clés, « officiels uniquement », badge « Exemple » | Fait | e2e (parcours) |
| Dépôt avec contrôle du type réel, empreinte et doublon ; versions ; association à un article ; archivage | Fait | circuits (fichiers) |
| Fiche article : plusieurs photos déposées ensemble ; photo principale choisie d'après le nom du fichier (« RÉF$all » puis « RÉF »), annoncée avant le dépôt (V1 du 21/12/2026) | Fait | photo-principale, e2e médias |
| Filtres mots-clés et « officiels » appliqués côté écran sur 300 médias au plus | Partiel | — |
| Rendus (miniatures redimensionnées), recadrage | **Non fait** | — |

## 5. Documents (GED)

| Fonction | État | Test |
|---|---|---|
| Liste, recherche (titre et texte), types (32), statut, expiration, confidentialité | Fait | droits |
| Versions verrouillées après validation (règle en base) | Fait | circuits |
| Circuit de validation par étapes et par rôle, motif obligatoire pour correction ou refus | Fait | circuits |
| Document déposé par un fournisseur : reste en validation, tâche à l'acheteur | Fait | circuits |
| Journal des consultations (aperçu et téléchargement, par personne) | Fait | ged |
| Corbeille / restauration | Partiel : aucun rôle n'a encore la permission `ged.delete` (à décider) | — |
| Lecture automatique (OCR / IA) | **Non fait** (attend la clé API) | — |

## 6. Studio design

| Fonction | État | Test |
|---|---|---|
| Tableau par statut (à créer → transmis au fournisseur), « Mes projets », retards | Fait | e2e (parcours) |
| Projet : brief, charte de la marque, conditionnement, versions de BAT | Fait | circuits |
| Circuit marketing → juridique / réglementaire → acheteur ; une version validée est figée | Fait | circuits, e2e design |
| Un BAT validé ne revient pas « en cours » (règle en base) | Fait | circuits |
| Transmission au fournisseur, confirmation du BAT usine | Fait | circuits |
| Annotations sur l'image du BAT | **Non fait** | — |

## 7. Portail fournisseur et partenaires

| Fonction | État | Test |
|---|---|---|
| Français / anglais / chinois selon la langue du compte | Fait | e2e portail (chinois) |
| Ses commandes seulement, jamais les brouillons ni les commandes en attente de validation | Fait | droits, e2e portail |
| Confirmation de commande, avancement de production (plafonné), retard → tâche critique à l'acheteur | Fait | circuits |
| Dépôt de documents (packing list, certificats), offres en réponse à une demande de prix | Fait | circuits |
| BAT à exécuter, échanges « partenaire » uniquement | Fait | droits |
| « Mes commandes » comme la liste interne : pastilles avec compteurs (À moi, En cours, Tous, chaque statut), n° proforma / votre n° / commande JONAS, photo du premier article dans sa vignette, dates (retard en rouge), production, prochaine action (V1 du 21/12/2026) | Fait | portail-commandes, e2e portail |
| Montant et acompte de ses commandes, comme en V1 (décision de la direction du 21/12/2026) : montant dans la devise de la commande (« Manquant » si un prix manque), total par devise ; « Acompte 30 % : à venir » dans la liste tant qu'il reste à payer ; sur la commande, acompte « payé » ou « à venir » (payé = paiement confirmé par la Finance) ; jamais de conversion en €, ni la liste des paiements internes | Fait | portail-commandes, e2e portail |
| Dates de chargement dépassées : une seule action « Mettre à jour les dates » ; son lien n'ouvre que les commandes concernées (« Commandes concernées », « Tout afficher ») | Fait | portail-commandes, e2e portail |
| Transitaire : ses conteneurs, dates modifiables, réception interdite, pas de coûts | Fait | droits, e2e transitaire |
| Messages d'erreur du serveur traduits | **Non fait** : ils restent en français | — |

## 8. Suivi des commandes et logistique

| Fonction | État | Test |
|---|---|---|
| Liste avec avancement, retards, quantités, ETD / ETA, montant (« Réservé » sans droit, « Manquant » si un prix manque) | Fait | droits |
| Validation : refusée sans droit ou si un prix manque ; crée le rétroplanning et les tâches ; prévient le fournisseur | Fait | circuits, e2e commande |
| Rétroplanning : étapes, retard avec motif obligatoire | Fait | circuits |
| Paiements : demandeur, valideur et confirmateur différents (API et base) | Fait | circuits |
| Conteneurs : tableau, arrivages, fiche, numéro ISO contrôlé, conflit de version | Fait | droits |
| Création de commande, de conteneur, affectation des lignes depuis l'écran | **Non fait** : à construire (la V1 reste l'outil pour cela) | — |
| Envoi de la commande au fournisseur (PDF, e-mail) | **Non fait** (volontairement) | — |

## 9. Navigation et recherche

| Fonction | État | Test |
|---|---|---|
| Menu selon les droits, réductible, mode sombre, mobile | Fait | e2e (transitaire sans catalogue) |
| Recherche globale Ctrl K : articles, commandes, conteneurs, fournisseurs, documents, projets design ; filtrée par droits | Fait | droits, e2e recherche |
| Notifications, tâches (personne ou équipe, prise d'une tâche d'équipe) | Fait | circuits, e2e tâches |
| Aucun lien mort : chaque lien produit par le serveur correspond à un écran | Fait | liens |

## 10. Socle

| Fonction | État | Test |
|---|---|---|
| Connexion Google Workspace (OIDC + PKCE) | Partiel : code prêt, **non connecté** (identifiant OAuth à créer) | — (pas de test réel de connexion, à votre demande) |
| Mot de passe + code à 6 chiffres, blocage des tentatives | Fait | socle |
| Journal en ajout seul | Fait | socle |
| Antivirus des fichiers : en attente → réservé au déposant ; infecté → bloqué ; trop gros pour l'antivirus → bloqué avec motif | Partiel : règles et protocole clamd testés (faux serveur) ; ClamAV réel et sa limite de taille à régler sur le serveur | ged, antivirus |
| Rôles de la V1 repris à l'identique (Pilote, Direction, Acheteur, Designer, Validation pack, Finance, Logistique, Fournisseur, Transitaire), comparés automatiquement au fichier de droits V1 | Fait | roles-v1 |
| Droit V1 en plus du rôle et accès temporaire V1 repris en exceptions de droit (avec date de fin) | Fait | migration, roles-v1 |
| Tâches automatiques réglementaires confiées à « Validation pack » (article par article), marketing et qualité à « Direction » : aucune tâche sans destinataire | Fait | roles-v1 |
| Taux de change de référence fixés par la Finance | Fait | droits |
| Reprise des données V1 | Partiel : script testé sur la sauvegarde ; rôles décidés (identiques à la V1) ; autres décisions à prendre (voir rapport 08) | migration (10 tests) |
| Déploiement OVH (Docker, sauvegardes, supervision) | Partiel : prêt, **non déployé** (accès serveur et validation des coûts nécessaires) | — |
| Intégrations Drive, Gmail, Agenda, Sheets, ERP TCI | **Non fait** (« Non connecté » affiché) | — |
