# 06 — Sauvegarde et restauration de Jonas Pilot V2

> **Statut** : scripts écrits et testés sur un **banc local** (PostgreSQL 16, pgBackRest 2.50 en
> dépôt local, restic 0.18.1 en dépôt local, age) : sauvegarde complète / différentielle /
> incrémentale, contrôle d'intégrité (y compris détection d'un dépôt corrompu), export logique
> chiffré puis restauration intégrale, restauration à un point nommé (PITR) après une mauvaise
> manipulation, test de restauration automatisé (succès, et échec détecté quand des données
> manquent). **Non testé** : le stockage objet OVH (S3, verrouillage d'objets), l'exécution via
> Docker Compose sur le serveur, la copie hors ligne. Les objectifs RPO/RTO ci-dessous sont
> des **engagements à démontrer** lors du premier exercice sur le serveur réel.

## 1. Objectifs

| Objectif | Cible | Mécanisme | Preuve |
|---|---|---|---|
| **RPO base** (perte maximale de saisies) | ≤ 1 h (en pratique ≤ 5–10 min) | archivage continu des WAL (`archive_timeout = 300 s`, envoi asynchrone) | métrique `pg_stat_archiver` (alerte si un WAL n'est pas archivé), âge de la dernière transaction restaurée dans le test mensuel |
| **RPO documents** | ≤ 1 h | instantané restic toutes les heures | alerte `SauvegardeFichiersEnRetard` (> 2 h 30) |
| **RPO en cas de destruction volontaire** des sauvegardes de la base | ≤ 24 h | export logique quotidien chiffré dans le bucket verrouillé (Object Lock) + copie hors ligne mensuelle | test semestriel de déchiffrement et de chargement |
| **RTO** (remise en service) | ≤ 4 h | procédures scriptées ci-dessous, serveur de secours (machine beta) | durée de restauration mesurée chaque mois ; exercice complet chronométré une fois par an |

## 2. Stratégie 3-2-1

```
  Copie 1 : production (disques du serveur, RAID chez OVH sur offre dédiée)
     │
     ├─ pgBackRest ──► Copie 2 : Object Storage OVH, région A (ex. Gravelines)
     │                  base : complète hebdo, différentielle quotidienne, WAL en continu
     │                  chiffrement AES-256 côté serveur Jonas (OVH ne voit que du chiffré)
     │
     ├─ restic ─────► Copie 3 : Object Storage OVH, région B (ex. Strasbourg)
     │                  documents toutes les heures + exports logiques quotidiens (age)
     │                  bucket VERSIONNÉ avec VERROUILLAGE D'OBJETS (anti-effacement)
     │
     └─ mensuel ────► Copie 4 : disque hors ligne (2 disques en rotation, un au coffre)
                        miroir des deux dépôts, réalisé depuis un poste Jonas (lecture seule S3)
```

**3** copies au moins, sur **2** types de support (stockage objet, disque), dont **1** hors site
et **1** hors ligne. Deux régions OVH distinctes : la perte d'un centre de données n'emporte
pas les deux dépôts.

### Ce qui est sauvegardé

| Donnée | Outil | Fréquence | Rétention |
|---|---|---|---|
| Base PostgreSQL (physique) | pgBackRest | complète dimanche 01:30 ; différentielle lun→sam 01:30 ; WAL en continu | 4 complètes (≈ 4 semaines de restauration à la minute près), 14 différentielles |
| Base PostgreSQL (logique, `pg_dump` + rôles sans mots de passe) | `export-logique.sh` + age | tous les jours 02:45 | 7 jours sur le serveur ; puis selon restic (jusqu'à 12 mois) |
| Documents DAM/GED (`/var/lib/pilot/<env>/fichiers`) | restic | toutes les heures (:17) | 48 horaires, 35 quotidiens, 12 hebdomadaires, 12 mensuels |
| Copie hors ligne | `copie-hors-ligne.sh` | mensuelle | 2 disques en rotation |
| Code source | GitHub + releases `/opt/pilot/<env>/releases` | à chaque version | historique git |
| Paramètres `pilot.env`, `supervision/` (sans secret) | copie dans le coffre / Drive restreint | à chaque modification | — |
| Secrets | coffre Jonas (gestionnaire + enveloppe scellée) | à chaque création/rotation | — |
| Certificats TLS, métriques Prometheus, journaux | non sauvegardés | — | regénérés / perte acceptée |

### Chiffrement et clés

| Dépôt | Chiffrement | Clé | Où la trouver en cas de sinistre |
|---|---|---|---|
| pgBackRest (bucket A) | AES-256-CBC côté client | `pgbackrest_cipher_pass` | coffre (enveloppe scellée) |
| restic (bucket B) | AES-256 + Poly1305 | `restic_password` | coffre (enveloppe scellée) |
| Exports logiques | age (X25519) | clé **privée** age, jamais sur le serveur | coffre (support amovible) |
| Disques hors ligne | dépôt restic local (mot de passe propre) + dépôt pgBackRest déjà chiffré | mot de passe de la copie | coffre |

> **Sans ces clés, aucune restauration n'est possible.** Contrôle annuel par une seconde
> personne que l'enveloppe scellée est complète et lisible.

### Verrouillage d'objets (bucket B)

Le bucket B est créé avec versionnage et **Object Lock** (mode et durée à valider avec Jonas ;
proposition : *conformité* 30 jours en prod, *gouvernance* 14 jours en beta). Un attaquant qui
obtient les clés S3 du serveur peut lister ou ajouter, et ses suppressions ne créent que des
marqueurs : les versions antérieures restent récupérables pendant la durée de verrouillage
(§5.5). À **tester sur OVH** avant la mise en production : compatibilité de restic avec un bucket
verrouillé (en-têtes de somme de contrôle exigés à l'écriture) et coût de stockage des versions.

Le bucket A (pgBackRest) n'est pas verrouillé (la rétention pgBackRest supprime des fichiers) ;
activer au minimum le **versionnage** avec expiration des anciennes versions. Si l'image embarque
une version de pgBackRest qui prend en charge `--repo-target-time`, la restauration depuis un
état antérieur du bucket versionné devient possible ; sinon, la protection contre l'effacement
de la base repose sur l'export logique quotidien (bucket B) et la copie hors ligne.

## 3. Mécanique (fichiers `deploy/backup/`)

| Script | S'exécute | Rôle |
|---|---|---|
| `lancer-tache.sh <env> <tâche>` | hôte (minuteries systemd) | lance chaque tâche dans un conteneur **jetable**, verrou par famille, publie les métriques `tache_<tâche>.prom` |
| `sauvegarde-base.sh` | conteneur `backup` | `init` (stanza), `complete`, `diff`, `incr`, `verifier` (intégrité de tout le dépôt), `info` |
| `sauvegarde-fichiers.sh` | conteneur `backup` | `init`, `sauvegarde`, `menage` (rétention + contrôle), `verifier [N%]`, `instantanes` |
| `export-logique.sh` | conteneur `backup` | `pg_dump` + rôles, chiffrés age, empreintes SHA-256, rétention locale |
| `test-restauration.sh` | conteneur `backup` | test mensuel complet, sans jamais toucher la production (§6) |
| `restaurer-base.sh` | hôte | remplacement de la base (PITR) ou instance « côté » |
| `restaurer-fichiers.sh` | hôte | restauration sans écrasement (défaut) ou en place |
| `copie-hors-ligne.sh` | poste/NAS Jonas | copie mensuelle hors ligne, contrôles |
| `etat-wal.sh` | hôte (toutes les 5 min) | état de l'archivage WAL pour Prometheus |

Toutes les tâches renvoient un code de retour non nul en cas d'échec (unité systemd en échec)
et alimentent les alertes : `TacheSauvegardeEnEchec`, `SauvegardeBaseEnRetard` (> 26 h),
`SauvegardeCompleteEnRetard` (> 8 j), `SauvegardeFichiersEnRetard`, `ExportLogiqueEnRetard`,
`ArchivageWalEnEchec`, `WalVolumineux`, `TestRestaurationEnEchec`, `TestRestaurationEnRetard`
(> 38 j), `MetriquesSauvegardeAbsentes`.

Commandes courantes (`P=/opt/pilot/<env>/courant/pilot-v2/deploy`) :

```bash
sudo $P/backup/lancer-tache.sh prod base-incr          # sauvegarde immédiate de la base
sudo $P/backup/lancer-tache.sh prod fichiers           # instantané immédiat des documents
sudo $P/backup/restaurer-base.sh prod --info           # sauvegardes disponibles, plage restaurable
sudo $P/backup/restaurer-fichiers.sh prod --lister     # instantanés restic
systemctl list-timers 'pilot-*'                        # prochaines exécutions
journalctl -u 'pilot-*@prod.service' --since today     # journaux des tâches
```

## 4. Arbre de décision

| Symptôme | Procédure |
|---|---|
| Un utilisateur a supprimé / modifié par erreur des articles, commandes… | §5.2 (base, instance « côté ») |
| Un document a disparu ou a été écrasé | §5.2 (documents) |
| Une mise à jour a abîmé des données | `05-deploiement.md` §8 puis §5.3 |
| Erreurs « invalid page » / « checksum », disque défaillant | §5.3 |
| Serveur détruit, inaccessible ou disque perdu | §5.1 |
| Suspicion d'intrusion | §5.4 **avant toute autre action** |
| Fichiers chiffrés / rançon / sauvegardes effacées | §5.5 |

Toute restauration en **production** est décidée par la direction Jonas (perte éventuelle de
saisies) et tracée dans le registre (§7).

## 5. Procédures

`P=/opt/pilot/prod/courant/pilot-v2/deploy` sauf mention contraire. Les durées sont des ordres de
grandeur à remplacer par les mesures du serveur réel.

### 5.1 Panne totale du serveur (matériel, centre de données, disque système)

**Objectif ≤ 4 h.** Plan de secours : la machine **beta** est dimensionnée pour accueillir la prod
(cf. annexe de dimensionnement) ; à défaut, un VPS commandé à la demande.

1. **Neutraliser l'ancien serveur** s'il peut redémarrer (mode rescue OVH) : deux serveurs
   écrivant dans le même dépôt pgBackRest seraient dangereux. (10 min)
2. **Nouveau serveur** : Étapes 0 et 1 de `05-deploiement.md` (audit, durcissement par paliers).
   (45–60 min, plus le délai de livraison si dédié)
3. **Configuration** : `pilot.env` et `supervision/` depuis le coffre ; **les mêmes secrets**
   que l'ancien serveur (les empreintes des mots de passe PostgreSQL sont dans la base restaurée ;
   si un mot de passe de rôle est perdu, appliquer après coup la procédure de rotation). (15 min)
4. **Code** : clone du dépôt, `deployer.sh preparer prod <version en service>` (version notée
   dans le registre ; sinon le dernier tag déployé), ou `importer-image` d'une image exportée.
   (15–20 min)
5. **Base** : rendre la version active sans démarrer une base vide, puis restaurer :
   ```bash
   sudo ln -sfn releases/<version> /opt/pilot/prod/courant
   sudo $P/backup/restaurer-base.sh prod --sans-copie           # dernière position disponible
   ```
   Le script restaure depuis le bucket A, rejoue les WAL, attend la promotion, affiche les
   comptages, puis lance une sauvegarde complète. (20–60 min selon la taille)
6. **Documents** :
   ```bash
   sudo $P/backup/restaurer-fichiers.sh prod --en-place --oui    # dernier instantané
   ```
   (débit OVH S3 → serveur à mesurer ; ordre de grandeur 10–30 min pour 100 Go)
7. **Remise en service** : `sudo $P/deployer.sh publier prod <version>` (front, Caddy,
   supervision ; aucune migration nouvelle), DNS vers la nouvelle IP si elle a changé (TTL
   court), minuteries `@prod`, `lancer-tache.sh prod fichiers`.
8. **Contrôles** : connexion, consultation d'articles récents, ouverture de documents récents ;
   les documents déposés dans la dernière heure peuvent manquer (RPO documents) : les lister
   avec l'équipe applicative à partir des références en base.

### 5.2 Suppression ou modification accidentelle

**Base de données** — sans toucher à la production :

```bash
sudo $P/backup/restaurer-base.sh prod --date "2026-12-20 14:05:00+01" --cote
sudo $P/pilot.sh prod exec postgres-cote psql -h /tmp -U postgres -d pilot      # examiner
sudo $P/pilot.sh prod exec -T postgres-cote pg_dump -h /tmp -U postgres -d pilot \
     --data-only --table=public.NOM_TABLE > /root/extraction.sql                 # extraire
sudo $P/backup/restaurer-base.sh prod --nettoyer-cote                            # nettoyer
```

La réinjection se fait avec l'équipe applicative (contrôle des doublons et des liens), jamais en
remplaçant toute la base pour quelques lignes. Si l'application propose une corbeille ou un
historique, les utiliser d'abord.

**Documents** — restauration sans écrasement, puis remise en place contrôlée :

```bash
sudo $P/backup/restaurer-fichiers.sh prod --date "2026-12-20 14:00" --chemin articles/12345
ls /var/lib/pilot/prod/restauration/fichiers-*/                      # contrôler
sudo cp -a --no-clobber /var/lib/pilot/prod/restauration/fichiers-<date>/articles/12345/. \
        /var/lib/pilot/prod/fichiers/articles/12345/
sudo chown -R 65532:65532 /var/lib/pilot/prod/fichiers/articles/12345
```

### 5.3 Corruption de données

- **Détection** : sommes de contrôle de pages PostgreSQL (activées à l'initialisation) — journal
  « invalid page » / « checksum verification failed » ; contrôle des pages par pgBackRest à
  chaque sauvegarde ; `sauvegarde-base.sh verifier` et le test mensuel ; RAID dégradé signalé
  par l'audit (`/proc/mdstat`) ou par OVH.
- **Matériel** : faire remplacer le disque par OVH ; si la base est atteinte, §5.1 (étape 5) sur
  le même serveur une fois le disque remplacé.
- **Corruption logique** (bogue, import erroné) : identifier l'instant d'apparition (journal des
  déploiements, journaux applicatifs), puis :
  - étendue limitée → instance « côté » à un instant antérieur et réparation ciblée (§5.2) ;
  - étendue large → remplacement à un instant ou un point nommé antérieur :
    ```bash
    sudo $P/backup/restaurer-base.sh prod --point avant-2.1.0-20261220-101500
    sudo $P/backup/restaurer-base.sh prod --date "2026-12-20 09:55:00+01"
    ```
    Le script conserve une **copie du volume actuel** (sauf `--sans-copie`) : rien n'est
    irréversible tant qu'elle n'est pas supprimée.

### 5.4 Compromission du serveur (intrusion suspectée)

1. **Isoler sans effacer** : couper l'accès public (pare-feu réseau OVH ou arrêt de l'interface
   depuis la console KVM), conserver le serveur en l'état pour analyse (instantané du disque si
   VPS ; copie de `/var/log`, `journalctl`, `ausearch -i`, journaux Caddy et CrowdSec).
2. **Révoquer depuis un poste sain**, dans cet ordre : clés S3 des utilisateurs `pgbackrest-prod`
   et `restic-prod` (empêche l'effacement des sauvegardes), clé de déploiement GitHub, secret
   OAuth Google, clé Anthropic, clés SSH et WireGuard des administrateurs, mots de passe.
3. **Prévenir** la direction Jonas ; si des données personnelles sont concernées, évaluer avec
   elle la notification à la **CNIL sous 72 h** (RGPD art. 33) et l'information des personnes.
4. **Dater l'intrusion** à partir des traces, puis **reconstruire sur un serveur neuf** (§5.1)
   avec **de nouveaux secrets**, en restaurant la base à un instant **antérieur** à l'intrusion
   (`--date`) et les documents depuis un instantané antérieur (`--date`). Ne jamais réutiliser
   les binaires, la configuration ou les images de l'ancien serveur : seulement les données.
5. Arbitrer avec la direction les saisies postérieures à l'instant choisi (instance « côté »
   pour les examiner) ; rotation complète des secrets (`05-deploiement.md` §10) ; rapport
   d'incident.

### 5.5 Rançongiciel (données chiffrées, sauvegardes effacées)

Traiter d'abord comme une compromission (§5.4), puis :

1. **Bucket B (restic, verrouillé)** : récupérer l'état du bucket **avant l'attaque** grâce aux
   versions conservées, depuis un poste sain disposant de rclone et d'une clé S3 de lecture :
   ```bash
   rclone copy --s3-version-at "2026-12-18 00:00:00" ovh-sbg:<bucket-B>/restic /secours/restic-20261218
   restic -r /secours/restic-20261218 snapshots          # mot de passe restic du coffre
   ```
   Les documents se restaurent alors depuis ce dépôt (`restic restore`), puis sont copiés sur le
   nouveau serveur.
2. **Bucket A (pgBackRest)** intact → restauration normale (§5.1, étape 5) à un instant antérieur.
   Bucket A détruit → par ordre de préférence : versions du bucket si `--repo-target-time` est
   disponible ; miroir pgBackRest du **dernier disque hors ligne** (≤ 1 mois, puis rejeu des WAL
   présents) ; **export logique** le plus récent (≤ 24 h) tiré du dépôt restic récupéré :
   ```bash
   # sur le poste administrateur (clé privée age sur support amovible)
   restic -r /secours/restic-20261218 restore latest --include /donnees/exports --target /secours/exports
   age -d -i /media/coffre/pilot-export.key /secours/exports/donnees/exports/pilot-prod-<date>.dump.age \
     | ssh prenom.nom@10.66.66.1 "sudo $P/pilot.sh prod exec -T postgres \
         pg_restore -U postgres -d pilot --clean --if-exists --exit-on-error --single-transaction"
   ```
   (la base `pilot` et les rôles existent après une publication sur le serveur neuf ; le schéma
   créé par les migrations est remplacé par `--clean`). Contrôler les comptages, puis, la base
   ayant un nouvel identifiant système, initialiser pgBackRest dans un **nouveau bucket A**
   (`PGBACKREST_S3_BUCKET`), `sauvegarde-base.sh init`, sauvegarde complète.
3. Changer **tous** les secrets ; réactiver les minuteries ; test de restauration immédiat.

### 5.6 Autres cas

| Cas | Conduite |
|---|---|
| Disque des documents perdu (prod, disque dédié) | remplacement, montage sur `/var/lib/pilot/prod/fichiers` (65532:65532), `restaurer-fichiers.sh prod --en-place` |
| Région OVH du bucket A indisponible | la production continue ; les WAL s'accumulent localement (file d'attente bornée à 8 Gio, au-delà pgBackRest les abandonne : trou de sauvegarde). Si l'indisponibilité dure : nouveau bucket dans une autre région, `init`, sauvegarde complète |
| Disque du serveur bientôt plein | alertes `DisquePresquePlein` / `DisqueSaturationPrevue` ; vérifier `WalVolumineux` (archivage bloqué) avant tout |
| Mot de passe restic ou pgBackRest perdu sur le serveur | coffre ; si le coffre est perdu aussi, les dépôts sont **irrécupérables** : refaire immédiatement de nouveaux dépôts et une sauvegarde complète |

## 6. Test de restauration automatisé et calendrier

Le test mensuel (`pilot-test-restauration@<env>.timer`, 1er dimanche à 05:00) :

1. restaure la dernière sauvegarde pgBackRest **et rejoue tous les WAL** dans un volume jetable,
   instance sans réseau et **sans archivage** (elle ne peut rien écrire dans le dépôt) ;
2. compare le **nombre exact de lignes de chaque table** avec la production (mêmes tables, aucune
   table vide à tort, écart ≤ `PILOT_TEST_TOLERANCE_PCT` %) ;
3. mesure l'âge de la dernière transaction restaurée (RPO effectif) et la **durée** (RTO base) ;
4. vérifie l'intégrité de tout le dépôt pgBackRest ;
5. relit 5 % des données restic et restaure un échantillon de documents comparés octet par
   octet (SHA-256) avec la production ;
6. publie `pilot_test_restauration_{succes,duree_base_secondes,ecart_donnees_secondes,tables,fichiers_identiques}`
   et écrit un rapport dans `/var/lib/pilot/<env>/rapports/`.

| Fréquence | Contrôle | Qui | Durée |
|---|---|---|---|
| continu | archivage WAL, âge des sauvegardes, échecs de tâches (alertes) | automatique | — |
| hebdomadaire | `restic check` (ménage du dimanche) | automatique | — |
| **mensuel** | test de restauration complet ci-dessus | automatique, rapport relu par l'admin | 5 min de lecture |
| mensuel | copie hors ligne + déchiffrement de l'export par la clé age (`--identite-age`) | admin Jonas | 1 h |
| trimestriel | instance « côté » à une date tirée au sort + restauration d'un document au hasard | admin | 1 h |
| semestriel | chargement complet d'un export logique déchiffré dans une base jetable | admin | 1 h |
| **annuel** | **exercice de reprise complète** (§5.1) sur la machine beta ou un VPS temporaire, **chronométré** (preuve du RTO) ; contrôle de l'enveloppe scellée par une 2e personne | admin + direction | ½ journée |

## 7. Registre des sauvegardes et restaurations

À tenir dans un document Google Workspace à accès restreint (une ligne par test, restauration
ou incident) :

| Date | Environnement | Type (test mensuel, côté, reprise, incident…) | Cible (date/point) | Durée mesurée | Écart de données | Résultat | Opérateur | Remarques |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |
