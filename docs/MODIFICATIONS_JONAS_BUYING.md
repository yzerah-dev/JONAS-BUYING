# JONAS BUYING – modifications à faire

**Partie 1 : portail fournisseur (lots 1 à 6). Partie 2 : côté Jonas (lots 7 à 12).** Les règles de travail valent pour les deux.

Pour : le Claude qui développe l'application.
Source : test complet du 18/12/2026 avec le compte PEARL (Ningbo Home Sourcing), sur https://jonas-buying.vercel.app.
L'audit a été fait depuis l'écran, sans accès au code. Les causes techniques sont donc à confirmer dans le code.

## Règles de travail

1. Lis d'abord le code concerné et dis-moi ce qui existe déjà.
2. Garde le design, les rôles, les routes et les données.
3. Travaille sur une branche, lot par lot, avec un aperçu avant chaque mise en production.
4. Ne corrige aucune donnée réelle : remets-moi la liste des anomalies (partie « Données à vérifier »).
5. N'envoie aucun mail ni booking réel pendant tes tests.
6. Toute règle de blocage doit exister côté serveur, pas seulement à l'écran.
7. Tous les nouveaux textes en FR, EN et ZH.

## Ce qui marche : ne pas casser

- Import d'une PI Excel : lignes, quantités, prix, colisage et m³ lus correctement, nouveaux produits détectés.
- Arrondi de la quantité au colis complet.
- Calcul des cartons par 20', 40' et 40' HC.
- Contrôle du format du numéro de conteneur (4 lettres + 7 chiffres).
- Affectation d'un produit à un conteneur en deux clics.
- Dépôt des documents et affichage mobile de l'accueil et des conteneurs.

---

## LOT 1 – Bloquant : données fausses ou règles contournables

### 1.1 Liste des tâches incomplète
- **Constat :** l'accueil affiche 15 actions. Or les 181 produits ont tous des champs obligatoires vides, soit 3 655 champs. « Mes produits » n'en signale qu'un.
- **Constat :** PF-2026-0013 affiche « Nothing to do » avec 20 packs « late » et 416 champs vides.
- **À faire :** une seule fonction calcule les tâches. L'accueil, les badges, les commandes et les produits l'utilisent tous.
- **Tâches à inclure :** booking, documents, conformité, champs obligatoires, découpe à envoyer, pack à valider, date de départ dépassée, message non lu.
- **À faire :** grouper par commande, jamais une tâche par champ. « Nothing to do » seulement si la liste est vide.
- **À faire :** ne pas réclamer par défaut les fiches des commandes déjà expédiées. Les mettre dans « À compléter plus tard ».
- **Validation :** PF-2026-0013 apparaît avec « 20 produits, 416 champs ».

### 1.2 Prix et quantités modifiables après signature
- **Constat :** sur la PI de test non signée, changer la quantité l'enregistre aussitôt, sans confirmation. Les mêmes champs de saisie sont présents sur les 25 commandes confirmées non expédiées, dont 1000051530 déjà chargée. Je n'ai pas modifié ces commandes réelles.
- **À faire :** lecture seule dès la signature, à l'écran et côté serveur.
- **À faire :** toute modification passe par « Request a change » : ancienne valeur, nouvelle valeur, motif, validation Jonas, historique.
- **Validation :** un appel direct au serveur avec le compte fournisseur est refusé sur une commande signée.

### 1.3 PI signée différente du fichier
- **Constat :** le fichier de test indique 240 pièces et 480 USD. Après modification, l'appli affiche 264 pièces, soit 504 USD, avec toujours le fichier v1 à signer.
- **À faire :** tout écart entre les lignes et le fichier bloque la signature. Demander une v2 du fichier, ou générer la PI depuis les lignes.
- **À faire :** montrer à Jonas les écarts ligne par ligne avant signature.

### 1.4 Valeurs inventées par défaut
- **Constat :** le produit de test affiche « 0.50 kg » alors que le fichier ne donne aucun poids. 61 des 181 fiches affichent exactement 0.50 kg, dont les poêles de 20, 24 et 28 cm.
- **Constat :** 31 fiches ont une matière contenant « à préciser », affichée comme une vraie donnée.
- **À faire :** aucune valeur par défaut. Afficher « Missing » et créer la tâche.
- **À faire :** lister les 61 poids à 0.50 kg pour vérification, sans les effacer.

### 1.5 Contrôles de cohérence absents
- **Constat :** la fiche accepte un MOQ de -5 et un poids net (9 kg) supérieur au brut (5 kg).
- **Constat :** saisir 40 × 30 × 20 cm remplace le volume de 0.050 à 0.024 m³ sans prévenir.
- **À faire :** bloquer les valeurs négatives ou nulles et le poids net supérieur au brut.
- **À faire :** si le volume change de plus de 5 %, demander confirmation et signaler l'effet sur la commande et le plan de chargement.

### 1.6 Statuts des commandes
- **Constat :** 6 commandes ont dépassé leur date de départ sans alerte : 1000051069, 1000051037, 1000051325, 1000051327, PF-2026-0022 et 1000051713.
- **Constat :** 1000051558 est « In production » mais se trouve dans un conteneur en transit.
- **Constat :** 1000051683 et 1000051350 sont « At sea » avant leur date de départ.
- **À faire :** calculer le statut depuis les conteneurs. Gérer le partiel : « 3/5 containers shipped ».
- **À faire :** départ dépassé sans conteneur parti = « Late », nouvelle date et motif obligatoires, Jonas notifié.

### 1.7 Échéances et paiements
- **Constat :** 1000051434 (180 096 USD) est due le 2 février 2027, soit 145 jours après le 10 septembre. Ses conteneurs sont partis les 9 novembre, 26 novembre et 6 décembre.
- **Constat :** 13 soldes échus, soit 174 172 USD, restent « Upcoming ».
- **Constat :** la PI de test non signée est déjà comptée dans « Still to receive » (+504 USD).
- **À faire :** échéance = date réelle du BL + délai, par conteneur, au prorata de la valeur chargée.
- **À faire :** statuts Upcoming, Due this week, Overdue, Paid. Exclure les PI non signées.
- **À faire :** paiement marqué « Paid » = copie du virement demandée à Jonas.

---

## LOT 2 – PI et création des produits

### 2.1 Nouvelle proforma
- **Constat :** un PDF est accepté mais aucune ligne n'est lue, et aucun message ne l'explique.
- **Constat :** taper une référence inconnue affiche « Aucun résultat », en français, sans proposer de créer le produit.
- **Constat :** le numéro de PI du fournisseur, présent dans le fichier, n'apparaît nulle part.
- **Constat :** la PI est créée sans message de confirmation clair. Ouvrir le lien d'une commande ne fait pas défiler jusqu'à elle.
- **À faire :** lire les PDF, ou afficher « PDF joint, saisissez les lignes ou envoyez l'Excel ».
- **À faire :** bouton « + Create new product » dans la recherche.
- **À faire :** champ « Supplier PI no. » obligatoire, avec alerte en cas de doublon.
- **À faire :** modèle Excel téléchargeable, avec un écran de contrôle ligne par ligne avant envoi.
- **À faire :** brouillon, puis « Withdraw » tant que Jonas n'a pas signé. Aujourd'hui, aucun bouton ne permet de retirer la PI.
- **À faire :** après envoi, message « Sent to JONAS », défilement jusqu'à la PI et étapes suivantes.

### 2.2 Nouveau produit
- **Constat :** le produit de test, sans famille, reçoit d'office les questions bois, EUDR et formaldéhyde.
- **Constat :** une référence provisoire subsiste sur une commande déjà signée : PROV-NINGBOHOME-MXFRNRLG0.
- **À faire :** famille de produit obligatoire dès la création. Elle détermine les questions de conformité.
- **À faire :** afficher la référence du fournisseur en premier tant que la référence Jonas n'existe pas.
- **À faire :** bloquer la signature si un produit n'a ni référence Jonas ni EAN, ou créer une tâche Jonas.

### 2.3 Remplissage des fiches
- **Constat :** 14 à 37 champs à saisir produit par produit, sans outil de masse.
- **À faire :** export et import Excel par commande ou par sélection, dans les deux sens, avec contrôle des erreurs.
- **À faire :** « Copy to similar products » et modèles par famille.
- **À faire :** calculer automatiquement volume, palettisation et poids de la palette.
- **À faire :** demander en deux temps. Avant signature : dimensions, poids, colisage, MOQ, délai. Avant production : conformité, marquage, palette.

---

## LOT 3 – Packs et documents produit

- **Constat :** 133 des 181 fiches affichent « Existing pack » et en même temps « Die cut : To upload ».
- **Constat :** CUI371 est validée par Direction, Moinard et Supplier, mais le pack reste « Being prepared by JONAS ».
- **Constat :** une proforma déposée comme MSDS est acceptée et passe « Documents » au vert.
- **À faire :** un seul statut de pack. « Existing pack » ne réclame pas de découpe.
- **À faire :** liste des documents exigés selon la famille, avec « 1/4 fournis ». Vert seulement quand tout est validé.
- **À faire :** statuts Missing, Sent, Approved, Rejected avec motif, Expired. Jonas valide chaque document.
- **À faire :** permettre au fournisseur de supprimer un fichier envoyé par erreur, tant qu'il n'est pas validé.
- **À faire :** regrouper conformité et documents produit. Aujourd'hui, ce sont deux endroits différents.
- **À faire :** côté fournisseur, remplacer « Moinard » par « Compliance ».

---

## LOT 4 – Plan de chargement, booking et documents conteneur

### 4.1 Plan de chargement
- **Constat :** la page déborde fortement à droite. La rangée de proformas est coupée.
- **Constat :** « New container » crée un 40HC sans demander la taille, même pour 1,1 m³ et sur une PI non signée.
- **Constat :** le remplissage vise 69 m³, soit 100 % de la capacité.
- **Constat :** les exemples de champs montrent des noms de clients Jonas : « JONAS, RAVATE, MAA… ».
- **À faire :** liste déroulante avec recherche pour choisir la proforma. Aucun défilement horizontal.
- **À faire :** choix 20', 40' ou 40HC, suggéré selon le volume. Alerte sous 85 % de remplissage. Jamais de groupage (LCL) : proposer la consolidation avec d'autres PI.
- **À faire :** bouton « Distribute the rest ». Cas réel : 30 valises de PF-2026-0001 tiennent à raison de 6 par conteneur (66,1 m³ sur 69).
- **À faire :** retirer tout nom de client des écrans fournisseur.
- **À faire :** conteneur réservable seulement si la PI est signée.

### 4.2 Booking
- **Constat :** PF-2026-0001 a été demandée le 25 novembre, relancée 4 fois, pour un chargement le 25 décembre. La page Conteneurs indique un départ le 30 décembre.
- **Constat :** les boutons « Prepare the plan » et « Adjust the plan » se ressemblent trop.
- **À faire :** une seule date de chargement et un seul ETD, affichés partout à l'identique.
- **À faire :** 21 jours minimum entre la demande et le chargement. En dessous, validation Jonas obligatoire.
- **À faire :** escalade à l'acheteur après 2 relances. Aucune validation par WeChat.
- **À faire :** réponses possibles : Accept, Propose another date avec motif, Partial shipment.
- **À faire :** garder les étapes visibles : demandé, confirmé par l'usine, proposé par le transitaire, accepté, chargé, parti.
- **À faire :** empêcher l'envoi au transitaire s'il reste des pièces non affectées, sauf confirmation explicite.

### 4.3 Documents conteneur
- **Constat :** 13 conteneurs « documents manquants », mais 9 partent entre le 28 décembre et le 15 janvier. Les 4 vrais retards sont en bas du groupe.
- **Constat :** le plan de chargement accepte un BL sur un conteneur non réservé, sans numéro, alors que l'autre page indique « After booking ».
- **Constat :** le Telex release existe dans le plan de chargement, pas dans la page Conteneurs.
- **À faire :** mêmes règles sur les deux pages. Invoice et Packing List avant départ ; BL et Telex après départ.
- **À faire :** BL refusé sans numéro de conteneur ni booking confirmé.
- **À faire :** tri : en retard, cette semaine, à venir. Afficher le nombre de jours de retard.
- **À faire :** dépôt groupé, fichiers rattachés par numéro de conteneur, avec contrôle avant envoi.
- **À faire :** comparer les quantités de la Packing List avec le plan et signaler les écarts.

---

## LOT 5 – Navigation et finitions

- Fusionner « My orders » et « My proformas » : même liste, deux écrans. Ajouter recherche et filtres À moi, Chez Jonas, En mer, Terminé.
- Réparer la cloche : point rouge affiché, mais aucun panneau ne s'ouvre au clic.
- Corriger le badge « My products » : il a disparu du menu alors que l'onglet « To do (1) » restait plein.
- Remettre la page en haut à chaque changement d'écran. Le défilement précédent est conservé.
- Traduire ce qui reste en français : « Aucun résultat », « Envoyé », « arrondi au colis », « Plan de ce conteneur », « jours », « Choisir », « Définir mon mot de passe », « Se déconnecter », titres des fiches.
- Traduire toutes les questions produit en chinois : elles restent en anglais.
- Montants toujours avec 2 décimales (on lit 44 714,7898 USD).
- Déplacer le logo de l'accueil vers le profil.
- Mobile : montrer les 4 rubriques sans défilement horizontal du menu.

---

## LOT 6 – Disposition, design et ergonomie

Maquettes des 7 écrans : https://claude.ai/artifact/91LhFcQB8TqVGbphqn1Eqz
Garder l'identité actuelle : vert, police et logo. C'est l'organisation des écrans qui change.

### 6.1 Règles communes à tous les écrans
- **Une page = une action principale.** Un seul bouton vert plein par bloc de travail. Les autres boutons sont blancs.
- **Couleurs :** rouge = en retard, orange = à faire, vert = terminé, bleu = en cours, gris = information. Aujourd'hui, l'orange sert aussi à toutes les dates « Wished loading », même sans urgence.
- **Jamais la couleur seule :** toujours un mot avec (« 6 days late », « Sent »).
- **Largeur utile :** 1 280 px au maximum pour les listes et formulaires. Sur grand écran, le numéro de commande est à gauche et son bouton tout à droite, avec un grand vide au milieu.
- **Alignement :** colonnes fixes. « Your turn », les statuts et les blocs ETA, CBM et Amount se décalent d'une ligne à l'autre.
- **Textes :** 14 px minimum pour les informations utiles, contraste 4,5:1. Titre de page 28 px, titre de bloc 18 px.
- **Boutons et champs :** 44 px de haut minimum, espacement de 8, 16 ou 24 px.
- **Retour après une action :** message clair au même endroit, dans la langue choisie, avec « Undo » quand c'est possible.
- **États à prévoir :** chargement, liste vide, erreur, enregistré.

### 6.2 Menu
- **Constat :** les pages Bookings, Containers, Loading plans et Proformas ne sont pas dans le menu. Elles allument toutes « My orders ».
- **À faire :** To do, Orders, Products, Containers, Loading plan, Payments. Le compteur rouge n'affiche que les retards ou les actions.
- **À faire :** fil d'Ariane sur les pages de détail (« Orders › PF-2026-0001 › Loading plan »).
- **Mobile (maquette 7) :** barre du bas avec To do, Orders, Products et More.

### 6.3 Accueil (maquette 1)
- **Constat :** trois grosses cartes de même poids, sans ordre d'urgence, puis le logo. La moitié de l'écran reste vide.
- **À faire :** une liste unique en trois groupes : Late, Before departure, Next. Chaque ligne indique quoi, pour quelle commande, pour quand, avec le bouton qui mène directement à l'action.
- **À faire :** zone de dépôt de fichiers en haut.

### 6.4 Commandes (maquette 5)
- **Constat :** environ 6 commandes visibles par écran sur 46. Un titre de semaine est répété pour une seule commande.
- **À faire :** tableau compact d'environ 12 lignes par écran : commande, départ, statut, prochaine action, montant.
- **À faire :** en-tête figé, recherche, filtres, tri. Les retards en premier, les commandes expédiées repliées.
- **À faire :** le détail s'ouvre sur sa propre page avec 4 onglets : Products, Loading, Documents, Payments.

### 6.5 Fiche produit (maquette 3)
- **Constat :** les 28 champs à remplir sont tout en bas, après la photo, le chat et les packs. Le libellé est à gauche et son champ très loin à droite.
- **À faire :** le travail à faire en haut. Cinq étapes avec le nombre de champs restants : Product, Pack and carton, Pallet, Compliance, Terms.
- **À faire :** libellé au-dessus du champ, dimensions sur une même ligne (L, l, H), unité toujours visible.
- **À faire :** « Save and continue », plus « Copy to similar products ».
- **À faire :** photo, pack et chat dans une colonne à droite, plus étroite.
- **À faire :** remplacer les trois grands cercles et la frise par un seul statut de pack.

### 6.6 Conteneurs (maquette 2)
- **Constat :** la même ligne montre trois boutons d'envoi, que le document soit exigible ou non. Aucune recherche.
- **À faire :** trois tableaux : Late, Leaving soon, At sea. L'état de chaque document est écrit en toutes lettres, avec un seul bouton par ligne.
- **Mobile :** une carte par conteneur, avec un bouton pleine largeur.

### 6.7 Plan de chargement et booking (maquette 4)
- **Constat :** trois colonnes étroites, un défilement horizontal de la page et un second dans le panneau de droite. Le plan et le booking sont sur deux pages séparées.
- **À faire :** une seule page de haut en bas : 1. Check the loading plan, 2. Confirm the date. Frise de 5 étapes en haut.
- **À faire :** conteneurs en grille qui passe à la ligne. Cliquer sur un conteneur ouvre son détail dans un panneau latéral.
- **À faire :** garder le glisser-déposer, avec le clic comme solution équivalente et un champ quantité.

### 6.8 Paiements (maquette 6)
- **Constat :** une seule longue liste, sans recherche ni filtre. Les soldes échus se mélangent aux futurs.
- **À faire :** quatre totaux : Overdue, Due in 7 days, Upcoming, Received.
- **À faire :** une ligne par conteneur avec la date du BL et l'échéance. Montants alignés à droite.
- **À faire :** copie du virement téléchargeable sur chaque ligne payée. Export Excel.
- Les maquettes 5, 6 et 7 utilisent des données fictives : ne pas les importer.

### 6.9 Contrôles d'ergonomie à passer
- [ ] À 390, 768, 1 280 et 1 920 px, aucune page ne défile horizontalement. Les tableaux larges défilent dans leur cadre.
- [ ] Depuis l'accueil, déposer un document prend 2 clics au maximum.
- [ ] Toute l'application s'utilise au clavier, avec un repère visible sur l'élément actif.
- [ ] Les textes chinois ne débordent pas des boutons.
- [ ] Pearl retrouve une commande par son numéro en moins de 10 secondes.

---

## Données à vérifier par Jonas (ne pas corriger automatiquement)

- 1000051069 : 0 USD pour 42 produits et 774 m³.
- 8 conteneurs sans proforma : PLAN-138, PLAN-144 à PLAN-149, TRHU6247949.
- 1000051530 : « single shipment » mais 5 conteneurs sur 3 dates.
- PF-2026-0022 : départ et arrivée le même jour.
- 12 acomptes payés (67 786 USD) sans copie de virement.
- 1 produit sur 181 sans EAN valide.

## Jeu de test déjà dans l'application

- PI **PF-2026-NINGBOHOME-01** (PO-JONAS-27046), titre « TEST CLAUDE - NE PAS TRAITER ».
- Produits **PROV-NINGBOHOME-MXT99ITQ0** et **PROV-NINGBOHOME-MXT99ITU1**.
- Conteneur **PLAN-NINGBOHOME-001**, avec un faux BL. Un faux MSDS est sur le premier produit.
- Ne pas signer. À supprimer après accord de Rudy, avec leurs fichiers et leur effet sur les totaux.

## Non testé

- Signature par Jonas et tout ce qui suit sur la PI de test.
- Envoi réel au transitaire, mails et notifications.
- Écrans côté Jonas : voir la partie 2.
- Sécurité du serveur et cloisonnement entre fournisseurs : à tester dans le code.

## Recette finale

- [ ] PF-2026-0013 est dans « To do » avec ses 20 produits.
- [ ] PLAN-063 (départ 15 janvier) ne réclame pas de BL.
- [ ] 1000051069 est « Late ».
- [ ] 1000051434 a une échéance par conteneur.
- [ ] Un prix signé est impossible à modifier, même par appel direct au serveur.
- [ ] Un fournisseur ne peut lire ni modifier les données d'un autre.
- [ ] MOQ négatif et poids net supérieur au brut sont refusés.
- [ ] Un produit sans poids affiche « Missing », pas 0.50 kg.
- [ ] Une PI dont les lignes diffèrent du fichier ne peut pas être signée.
- [ ] Une PI non signée n'entre dans aucun total.
- [ ] Le plan de chargement ne déborde plus, sur ordinateur et sur mobile.
- [ ] Aucun texte français en mode EN ou ZH, hors désignations des produits.

Suis l'ordre conseillé à la fin de la partie 2. À la fin de chaque lot, donne-moi : ce qui a changé, l'aperçu, les tests passés et ce qui reste.

---
---

# PARTIE 2 – CÔTÉ JONAS (compte Direction)

Test du 18/12/2026 au soir avec le compte Rudy Zerah, rôle Direction. Lecture seule : rien n'a été signé, envoyé, modifié ni supprimé.
Maquettes (page privée, à ouvrir avec le compte de Rudy) : https://claude.ai/artifact/Tsg8JD3fU5WU7zfnfnqymE

**Ce qui marche : ne pas casser.** Vue par semaine, recherche, filtres, fiche produit avec prix de revient et grille tarifaire, journal d'activité, matrice des droits, tampon, plan de chargement, conditions de paiement par fournisseur.

## LOT 7 – Contrôles avant d'engager Jonas

### 7.1 Signature
- **Constat :** sur la PI de test, aucun écran consulté n'affiche l'écart entre le fichier (480 USD) et la commande (504 USD). Le bouton « Signer » est actif. Je ne l'ai pas cliqué.
- **Constat :** les 2 produits n'ont ni marque ni EAN. Le titre « TEST CLAUDE - NE PAS TRAITER » et le n° de PI du fournisseur ne s'affichent pas.
- **À faire :** écran de contrôle avant signature (maquette 2) : comparaison ligne par ligne, puis contrôles bloquants.
- **À faire :** « Signer » désactivé tant qu'un contrôle est bloquant. Forçage réservé à la Direction, avec motif enregistré au journal.

### 7.2 Nouvelle commande
- **Constat :** le formulaire s'ouvre avec le fournisseur AJ UNION déjà choisi. Risque de commander au mauvais fournisseur.
- **À faire :** champ vide et obligatoire. Récapitulatif avant « Passer la commande ».

### 7.3 Modifier ou supprimer une commande engagée
- **Constat :** sur 1000051530, déjà bookée, les prix et quantités sont des champs de saisie et « Supprimer » reste proposé.
- **À faire :** verrouiller après signature. Passer par un avenant : avant, après, motif, accord du fournisseur.
- **À faire :** interdire la suppression d'une commande signée, bookée ou payée. Proposer « Annuler » avec motif.

### 7.4 Journal
- **Constat :** la quantité est notée « 240 → 250 », mais la valeur enregistrée est 264 après arrondi au colis.
- **Constat :** « Images des coloris : création impossible » (JO-N064) se répète et apparaît au nom de Rudy, sans action de sa part.
- **À faire :** noter la valeur réellement enregistrée. Attribuer les tâches automatiques à « Système » et arrêter les essais après 3 échecs.

## LOT 8 – Chiffres qui se contredisent

| Sujet | Un écran dit | Un autre dit |
| --- | --- | --- |
| Retards de départ | Performance : « Retard 0 », « À l'heure 100 % », « Mer calme » | Booking : 35 commandes sans booking dont le départ est dépassé |
| À booker sous 3 semaines | Performance : 8 conteneurs | Booking : 42 proformas, dont 35 déjà dépassées |
| Port d'arrivée | Performance : tous vers Le Havre | Conteneurs : 110 vers Dunkerque, 77 vers Le Havre |
| Booking JINHUA du 1er au 3 décembre | Booking : « À demander » | Performance : « Booking demandé » |
| 1000051633 | Booking : « À demander » | Conteneurs : booking SHAS00300475 |
| Fiche CUI371 | Jonas : 91 %, 1 champ à compléter | Fournisseur : 28 champs à remplir |
| Solde NHS échu | Finance Jonas : « En retard » | Portail fournisseur : « Upcoming » |
| Droit de changer le statut | Matrice : pas pour la Direction | Commande : « Forcer le statut (Direction, Pilote) » |

- **À faire :** une seule fonction de calcul par indicateur, utilisée par tous les écrans et les deux portails.
- **À faire :** un départ passé n'est jamais « sous 3 semaines ». Créer la catégorie « Départ dépassé ».
- **À faire :** cliquer sur un chiffre ouvre exactement la liste qui le compose.
- **À vérifier :** 1000051434. La fiche commande annonce une échéance « recalculée au départ réel », mais celle-ci reste calculée sur la date prévue.

## LOT 9 – Conteneurs et booking

- **Constat :** 59 des 85 conteneurs « En transit » ont un départ encore marqué « prévu ».
- **Constat :** 17 conteneurs dépassent 100 % : PLAN-073 affiche 652,4 m³ (946 %), EGSU9275936 et EITU8053187 chacun 182 %.
- **Constat :** 32 conteneurs affichent 0 m³.
- **Constat :** 6 ont une arrivée dépassée, dont PLAN-110 (+70 jours), EITU9714511 et EGSU0079249 (+31 jours).
- **Constat :** « dunkerke » et « Dunkerque » sont deux valeurs. TCLU1500605 a un n° de booking mais reste « À booker ».
- **Constat :** les notifications « Arrivée sous 7 jours » citent des arrivées du 17 novembre.
- **À faire :** « En transit » exige un n° de conteneur et une date de départ réelle.
- **À faire :** alerte au-dessus de 100 %, blocage au-dessus de 110 %, sauf accord motivé.
- **À faire :** ports choisis dans une liste. Fusionner les doublons après accord de Rudy.
- **À faire :** écran Booking en trois groupes (maquette 3) : départ dépassé, sous 21 jours, plus tard.
- **À faire :** « Demande de booking » ouvre toujours un aperçu du message avant envoi. Je n'ai pas cliqué pour vérifier si c'est déjà le cas.
- **À faire :** avant de redemander un booking, vérifier si la commande est déjà dans un conteneur parti (cas de 1000051558).
- **À trancher par Rudy :** l'acheteur n'a pas le droit « Bookings, départ, réception, ETA », alors que le booking doit se faire à la commande.

## LOT 10 – Utilisateurs, fournisseurs et accès

- **Constat :** 6 utilisateurs ont une adresse fictive en @jonas.example : Rudy, Yoni, Finance, ABIR, Eric Jallon et Moinard. Les mails envoyés à ces adresses n'arriveront pas.
- **Constat :** 39 fournisseurs sur 43 n'ont aucun accès au portail. PASSION est indiqué sans accès, alors que Michelle y est active.
- **Constat :** 11 adresses mail seulement sont visibles sur les 43 fiches fournisseurs.
- **Constat :** un compte fournisseur de top union win home utilise une adresse @jonas-france.com.
- **Constat :** l'accès « Pilote » temporaire d'Appro se termine le 31/12/2026.
- **Constat :** les Paramètres indiquent « Aucune CGA déposée », mais le fournisseur voit « Conditions d'achat.pdf ».
- **À faire :** refuser les adresses fictives. Bandeau « e-mail manquant » et test d'envoi par utilisateur.
- **À faire :** tableau d'avancement par fournisseur : contact, e-mail, accès créé, première connexion.
- **À faire :** validation légale « sans Moinard » réservée à un cas d'urgence, avec motif et signalement visible sur le produit.

## LOT 11 – Produits et finance

- **Constat :** 67 des 826 produits ont un prix d'achat à 0, tous avec une quantité commandée. 58 affichent un volume nul.
- **Constat :** le stock est à 0 sur les 826 produits. La donnée n'est sans doute pas reliée à l'ERP.
- **Constat :** le panier contient 50 000 cartons pour 0,0 m³.
- **Constat :** la liste des matières contient des dizaines de phrases libres (« Acier inoxydable probable »). Les rayons ont des doublons : « BAGAGERIE & VOYAGE », « BAGAGERIE », « Bagagerie ».
- **Constat :** 140 packs sur 293 n'ont pas de designer, et 69 sont en retard.
- **Constat :** 129 échéances en retard : 2 099 845 USD et 301 015 €. 28 sont antérieures au 1er octobre.
- **Constat :** le dollar est saisi à la main à 0,93 €. Il est juste aujourd'hui, mais rien n'assure sa mise à jour.
- **À faire :** prix ou volume à 0 = « Manquant », jamais un prix de revient calculé. Blocage à la commande.
- **À faire :** stock non relié = « Non connecté », pas 0.
- **À faire :** matières et rayons en listes fermées. Le texte de l'IA va dans un champ « Remarque ».
- **À faire :** cours du jour automatique, avec date affichée et cours figé à la signature de chaque commande.
- **À faire :** finance par ancienneté (moins de 30 jours, 30 à 90, plus de 90), par fournisseur, avec le total en euros.
- **À faire :** si une échéance est payée mais non saisie, la solder en lot après contrôle de la Finance.

## LOT 12 – Disposition et ergonomie côté Jonas

- **Accueil (maquette 1) :** « À traiter » devient la première page. Trois blocs : à décider par moi, retards de l'équipe, données à corriger. Chaque ligne a un responsable.
- **Performance :** remplacer le globe, qui occupe la moitié de l'écran, par les retards et les arrivées. Garder le globe en option.
- **Commande :** 8 boutons en haut de page. Garder l'action suivante et mettre le reste dans « Plus ». « Supprimer » ne doit pas être à côté d'« Annuler ».
- **Développement :** quatre rangées de filtres avant la liste. Les regrouper en une, plus « Filtrer ».
- **Fiche produit :** 13 onglets. En garder 5 : Produit, Pack, Conformité, Commandes et logistique, Prix et ventes.
- **Produits :** « + 1 carton » est le bouton le plus visible de chaque carte. Le rendre secondaire.
- **Notifications :** regrouper (« 12 arrivées cette semaine »), trier par urgence, retirer ce qui est dépassé. Badge exact au lieu de « 9+ ».
- **Bouton Assistant :** il recouvre le dernier bouton des listes. Laisser une marge en bas de page.
- **Vitesse :** la première ouverture a pris entre 9 et 17 secondes. Viser moins de 3 secondes : charger d'abord la page affichée, puis le reste.

## Recette côté Jonas

- [ ] La PI de test ne peut pas être signée tant que l'écart de 24 USD existe.
- [ ] Le nombre de départs dépassés est le même dans Performance, Booking et les notifications.
- [ ] Le formulaire de commande s'ouvre sans fournisseur choisi.
- [ ] 1000051530 ne peut être ni supprimée ni modifiée sans avenant.
- [ ] Aucun conteneur « En transit » sans date de départ réelle.
- [ ] Aucun utilisateur actif avec une adresse @jonas.example.
- [ ] Un produit à 0 USD affiche « Manquant ».
- [ ] CUI371 affiche le même nombre de champs manquants chez Jonas et chez le fournisseur.

## Ordre conseillé

1. Lots 1 et 7 : règles qui engagent de l'argent.
2. Lots 8 et 10 : chiffres justes et mails qui arrivent.
3. Lots 2, 3, 4 et 9 : PI, packs, booking et conteneurs.
4. Lots 5, 6, 11 et 12 : confort, données et design.

## Non testé côté Jonas

Signature, envoi de commande, demande de booking, paiements, validation de pack, assistant, offres de prix en détail, rôles autres que Direction et Fournisseur.
