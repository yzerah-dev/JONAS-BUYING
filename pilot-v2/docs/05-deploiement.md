# 05 — Déploiement de Jonas Pilot V2 sur OVHcloud

> **Statut** : procédure prête, **jamais exécutée sur un serveur réel**. Les fichiers de
> `pilot-v2/deploy/` ont été validés localement (syntaxe, analyse statique, banc PostgreSQL /
> pgBackRest / restic, configuration Compose rendue) mais aucun serveur Jonas n'a été touché.
> La première exécution se fait avec un administrateur Jonas, étape par étape.
>
> **Règles impératives** : la V1 (Vercel + Supabase) reste en service et n'est jamais modifiée ;
> la V2 est d'abord installée en **beta** ; aucun passage en production sans la **validation
> explicite** de la direction de Jonas France.

## Sommaire

1. [Vue d'ensemble](#1-vue-densemble)
2. [Prérequis à réunir](#2-prérequis-à-réunir-avant-le-jour-j)
3. [Étape 0 — Audit du serveur](#3-étape-0--audit-du-serveur-lecture-seule)
4. [Étape 1 — Durcissement](#4-étape-1--durcissement-du-serveur)
5. [Étape 2 — Configuration de la beta](#5-étape-2--configuration-de-lenvironnement-beta)
6. [Étape 3 — Premier déploiement](#6-étape-3--premier-déploiement-de-la-beta)
7. [Mise à jour](#7-mise-à-jour-dune-version)
8. [Retour arrière](#8-retour-arrière)
9. [Passage en production](#9-passage-en-production-après-validation-explicite)
10. [Gestion et rotation des secrets](#10-gestion-et-rotation-des-secrets)
11. [Environnement de développement local](#11-environnement-de-développement-local)
12. [Points d'intégration avec le code applicatif](#12-points-dintégration-avec-le-code-applicatif)

---

## 1. Vue d'ensemble

```
                    Internet (80/443 uniquement)
                               │
                ┌──────────────▼──────────────┐   réseau « edge »
                │ caddy  TLS Let's Encrypt,   │
                │ en-têtes stricts, limitation│
                │ de débit, front statique    │
                └──────────────┬──────────────┘
                               │ /api/*
     ┌─────────────────────────▼─────────────────────────┐  réseau « interne » (sans Internet)
     │  api (Node 22, non root, FS lecture seule)         │
     │  worker (même image, --worker)                     │──► clamav (réseau « antivirus »)
     │  postgres 16 (aucun port publié) ◄── backup jetable│
     └─────────────────────────┬─────────────────────────┘
                               │ réseau « sortie_base » (S3 uniquement)
          ┌────────────────────┴──────────────────────┐
          ▼                                           ▼
  Object Storage OVH région A            Object Storage OVH région B (Object Lock)
  pgBackRest (base, WAL, chiffré)        restic (documents + exports logiques chiffrés)

  Administrateurs ──WireGuard──► SSH (clés) ──► tunnels vers Grafana / Prometheus (127.0.0.1)
```

| Environnement | Machine | Adresse | Données | Accès |
|---|---|---|---|---|
| dev | poste développeur | `http://localhost` | fictives | développeur |
| beta | serveur OVH n°1 | `https://pilot-beta.<domaine>` | copie V1 / jeu d'essai | bureau Jonas + VPN (filtrage IP), testeurs |
| prod | serveur OVH n°2 (recommandé) | `https://pilot.<domaine>` | réelles | tous les utilisateurs |

Chaque environnement a son **projet Compose** (`pilot-beta`, `pilot-prod`), sa base, ses volumes,
ses secrets, ses buckets et ses sauvegardes. Rien n'est partagé entre beta et prod.

### Arborescence sur le serveur (créée par `durcissement.sh`)

| Chemin | Contenu | Droits |
|---|---|---|
| `/etc/pilot/<env>/pilot.env` | paramètres (copie de `deploy/env/<env>.env.example`) | root 0640 |
| `/etc/pilot/<env>/secrets/` | un fichier par secret | dossier 0700, fichiers root:10001 0440 |
| `/etc/pilot/<env>/supervision/` | `alertmanager.yml` (root:10001 0640), `cibles-https.yml` (0644) | 0755 |
| `/opt/pilot/<env>/depot` | clone git (lecture seule) du dépôt | root |
| `/opt/pilot/<env>/releases/<version>` | code extrait d'un tag | root |
| `/opt/pilot/<env>/courant` | lien vers la version active | root |
| `/srv/pilot/<env>/versions/<version>` + lien `web` | front statique servi par Caddy | 0755 |
| `/var/lib/pilot/<env>/fichiers` | documents DAM/GED (disque dédié en prod) | 65532:65532 0750 |
| `/var/lib/pilot/<env>/{exports,metriques,rapports,restauration}` | sauvegardes logiques, métriques, rapports | root |
| `/var/log/pilot/<env>/` | journaux Caddy, déploiements | root 0750 |

Les documents ne sont **pas** sous `/srv/pilot/<env>` : ce dossier est monté dans Caddy.

### Fichiers de `pilot-v2/deploy/`

| Fichier | Rôle |
|---|---|
| `docker-compose.yml` | services, réseaux, limites, secrets ; profils `monitoring`, `sauvegarde`, `restauration`, `outils` |
| `Dockerfile`, `docker/lancer.mjs` | image API/worker (multi-étapes, distroless, non root) |
| `caddy/` | image Caddy (module de limitation de débit) et `Caddyfile` |
| `postgres/` | image PostgreSQL 16 + pgBackRest + restic + age, configuration durcie, rôles |
| `backup/` | scripts de sauvegarde, restauration, test de restauration, copie hors ligne |
| `systemd/` | minuteries des sauvegardes (une instance par environnement : `@beta`, `@prod`) |
| `monitoring/` | Prometheus, règles d'alerte, Alertmanager, sondes HTTPS |
| `ovh/` | `audit-serveur.sh` (lecture seule) et `durcissement.sh` (simulation par défaut) |
| `pilot.sh` | enveloppe `docker compose` qui impose le bon environnement |
| `deployer.sh` | préparer / publier / retour / export-import d'image |

---

## 2. Prérequis à réunir avant le jour J

| # | Élément | Responsable | Remarque |
|---|---|---|---|
| 1 | Serveur(s) OVHcloud Debian 12 ou Ubuntu 24.04 | Jonas | voir `annexes/dimensionnement-ovh.md` ; accès au manager (console KVM/IPMI, mode rescue) |
| 2 | Domaine : enregistrements `A`/`AAAA` `pilot-beta.<domaine>` → IP du serveur beta | Jonas | TTL court (300 s) pendant la mise en place |
| 3 | Client OAuth Google Workspace « Application Web » | admin Google Jonas | écran de consentement **Interne** ; origine `https://pilot-beta.<domaine>` ; URI de redirection donnée par le module d'authentification de l'application |
| 4 | Object Storage OVH : bucket A (région 1, ex. GRA) et bucket B (région 2, ex. SBG) **par environnement** | Jonas | bucket B créé **avec versionnage et verrouillage d'objets (Object Lock)** — à activer à la création |
| 5 | Utilisateurs S3 distincts : `pgbackrest-<env>` (bucket A), `restic-<env>` (bucket B), `lecture-<env>` (lecture seule, copie hors ligne) | Jonas | droits limités à leur bucket (politique S3 OVH, à vérifier dans le manager) |
| 6 | Paire de clés **age** pour les exports logiques | Jonas | générée **hors serveur** (`age-keygen -o pilot-export.key`) ; seule la clé publique `age1…` va sur le serveur |
| 7 | Poste(s) administrateur avec client WireGuard et clé SSH ed25519 (idéalement clé matérielle) | chaque admin | clés privées générées et conservées sur le poste |
| 8 | Relais SMTP Google Workspace autorisant l'IP du serveur | admin Google Jonas | alertes par e-mail sans mot de passe stocké |
| 9 | Coffre à secrets | Jonas | gestionnaire de mots de passe d'entreprise + enveloppe scellée au coffre pour les secrets de reprise (§10) |
| 10 | Supervision externe (Uptime Kuma hébergé ailleurs, ou sonde OVH) | Jonas | voir `07-securite-exploitation.md` |

---

## 3. Étape 0 — Audit du serveur (lecture seule)

Le script `deploy/ovh/audit-serveur.sh` ne modifie rien et ne lit aucun secret (pas de
`/etc/shadow`, pas de clé privée, uniquement le **nombre** de clés autorisées).

```bash
# depuis le poste administrateur
scp pilot-v2/deploy/ovh/audit-serveur.sh <compte>@<ip-serveur>:/tmp/
ssh <compte>@<ip-serveur>
sudo bash /tmp/audit-serveur.sh --sortie ~/audit-$(hostname -s).txt
less ~/audit-*.txt          # la fin contient une synthèse des points d'attention
```

Transmettre le rapport par un canal interne (Drive Jonas à accès restreint) : il contient des
adresses IP et des noms de comptes. Points à examiner : OS et version, disques et RAID, espace
libre, ports en écoute, configuration SSH effective, pare-feu existant, Docker déjà installé.

---

## 4. Étape 1 — Durcissement du serveur

`deploy/ovh/durcissement.sh` est **en simulation par défaut** : il affiche chaque commande et la
différence de chaque fichier, sans rien écrire. Il est idempotent et sauvegarde toute version
précédente d'un fichier dans `/var/backups/pilot-durcissement/<horodatage>/`.

### 4.1 Préparer les paramètres (sur le serveur, en root)

Le dépôt n'étant pas encore sur le serveur, copier d'abord le dossier `ovh/` depuis le poste
administrateur : `scp -r pilot-v2/deploy/ovh <compte>@<ip-serveur>:/tmp/pilot-ovh`.

```bash
sudo install -d -m 0700 /root/pilot-durcissement/cles-admins
sudo install -m 0600 /tmp/pilot-ovh/durcissement.conf.example /root/pilot-durcissement/durcissement.conf
sudoedit /root/pilot-durcissement/durcissement.conf          # ADMINS, IP, environnements…
# une clé PUBLIQUE par administrateur (ed25519 ou sk-*) :
sudo cp prenom.nom.pub /root/pilot-durcissement/cles-admins/prenom.nom.pub
```

Fichier des postes WireGuard `/root/pilot-durcissement/wireguard-pairs.conf` (clés **publiques**
seulement ; toute ligne autre que `PublicKey`, `AllowedIPs`, `PersistentKeepalive` est refusée) :

```ini
# Poste de prenom.nom  (sur le poste : wg genkey | tee poste.key | wg pubkey > poste.pub)
[Peer]
PublicKey = <contenu de poste.pub>
AllowedIPs = 10.66.66.10/32
```

### 4.2 Simuler, relire, appliquer par paliers

```bash
sudo -i                                   # shell root pour toute l'étape
install -d -m 0700 /root/pilot-durcissement/ovh && cp /tmp/pilot-ovh/* /root/pilot-durcissement/ovh/
cd /root/pilot-durcissement/ovh
./durcissement.sh --conf /root/pilot-durcissement/durcissement.conf | less   # SIMULATION
```

Garder **ouvertes** la session SSH initiale et la console KVM du manager OVH pendant les
paliers 2 à 5. Application recommandée en cinq paliers :

| Palier | Commande (`./durcissement.sh --conf … --appliquer --etapes …`) | Contrôle avant de continuer |
|---|---|---|
| 1 | `paquets,fuseau,sysctl,journaux,comptes,mises-a-jour,docker,arborescence` | `docker version` ; `id prenom.nom` ; mot de passe sudo saisi |
| 2 | `wireguard` | sur le poste : tunnel actif, `ping 10.66.66.1`, `ssh prenom.nom@10.66.66.1` puis `sudo -v` |
| 3 | `ssh` | **nouvelle** connexion `ssh prenom.nom@10.66.66.1` OK ; `ssh root@…` refusé |
| 4 | `crowdsec,audit` | `sudo cscli metrics` ; `sudo cscli bouncers list` ; `sudo auditctl -l` |
| 5 | `parefeu` | le script attend « CONSERVER », tapé **après** une nouvelle connexion réussie via le VPN ; sinon annulation automatique (180 s) |

Configuration WireGuard du poste (la clé privée ne quitte jamais le poste) :

```ini
[Interface]
PrivateKey = <contenu de poste.key>
Address = 10.66.66.10/32

[Peer]
PublicKey = <clé publique du serveur, affichée par le palier 2>
Endpoint = <IP publique du serveur>:51820
AllowedIPs = 10.66.66.1/32
PersistentKeepalive = 25
```

Après validation : relancer `audit-serveur.sh` (la synthèse ne doit plus signaler SSH par mot de
passe, root autorisé, ni l'absence de pare-feu) ; décider avec Jonas du retrait du compte par
défaut de l'image OVH (`debian` / `ubuntu`, qui ne peut déjà plus se connecter en SSH) et de son
fichier `/etc/sudoers.d/90-cloud-init-users`.

> Si beta et prod partagent un jour la même machine (déconseillé) : une IP publique
> additionnelle par environnement (`PILOT_IP_PUBLIQUE`) et `ADMIN_BIND_IP=127.0.0.2` pour la beta
> (les ports de supervision 3000/9090/9093 sont sinon en conflit).

---

## 5. Étape 2 — Configuration de l'environnement beta

### 5.1 Code source

Le serveur obtient le code par une **clé de déploiement GitHub en lecture seule** (jamais un
compte personnel) :

```bash
sudo ssh-keygen -t ed25519 -N '' -C "deploiement-pilot-beta" -f /root/.ssh/deploiement_pilot
# ajouter /root/.ssh/deploiement_pilot.pub dans GitHub > dépôt > Settings > Deploy keys (lecture seule)
sudo GIT_SSH_COMMAND="ssh -i /root/.ssh/deploiement_pilot" \
  git clone git@github.com:<organisation>/JONAS-BUYING.git /opt/pilot/beta/depot
sudo git -C /opt/pilot/beta/depot config core.sshCommand "ssh -i /root/.ssh/deploiement_pilot"
```

### 5.2 Paramètres

```bash
D=/opt/pilot/beta/depot/pilot-v2/deploy
sudo install -m 0640 -o root -g root $D/env/beta.env.example /etc/pilot/beta/pilot.env
sudoedit /etc/pilot/beta/pilot.env      # remplacer chaque CHANGE_ME
```

À renseigner : domaine, e-mail ACME, IP autorisées (bureau + `10.66.66.0/24` + IP publique du
serveur pour les sondes), identifiant client Google, buckets/régions, clé publique age,
dimensionnement (`PG_*`, `*_MEMOIRE`). Ne **jamais** mettre de secret dans ce fichier.

### 5.3 Secrets

```bash
sudo -i
cd /etc/pilot/beta/secrets && umask 077
# secrets générés localement (48 caractères, sans retour à la ligne)
gen() { [ -s "$1" ] || head -c 48 /dev/urandom | base64 | tr -d '\n/+=' | cut -c1-48 > "$1"; }
for s in pg_superuser_password pg_app_password pg_supervision_password session_secret \
         pgbackrest_cipher_pass restic_password grafana_admin_password; do gen "$s"; done
# secrets fournis par Google / OVH / Anthropic : saisie masquée, rien dans l'historique
saisir() { local v; read -rsp "$1 : " v; echo; printf '%s' "$v" > "$1"; }
saisir google_client_secret
saisir pgbackrest_s3_key ; saisir pgbackrest_s3_key_secret
saisir restic_s3_key     ; saisir restic_s3_key_secret
: > anthropic_api_key    # vide = IA désactivée (sinon : saisir anthropic_api_key)
chown root:10001 ./* && chmod 0440 ./* && chmod 0700 .
ls -l                     # 13 fichiers, -r--r----- root 10001
exit
```

**Immédiatement** après : copier `pgbackrest_cipher_pass` et `restic_password` (et les clés S3
lecture seule) dans le coffre Jonas (§10.1). Sans eux, les sauvegardes sont **illisibles**.

### 5.4 Supervision

```bash
sudo install -m 0640 -o root -g 10001 $D/monitoring/alertmanager.yml.example /etc/pilot/beta/supervision/alertmanager.yml
sudo install -m 0644 -o root -g root $D/monitoring/cibles-https.yml.example /etc/pilot/beta/supervision/cibles-https.yml
sudoedit /etc/pilot/beta/supervision/alertmanager.yml /etc/pilot/beta/supervision/cibles-https.yml
```

---

## 6. Étape 3 — Premier déploiement de la beta

Une version = un **tag git** `v<version>` (ex. `v0.1.0`) posé par l'équipe de développement.

```bash
D=/opt/pilot/beta/depot/pilot-v2/deploy
sudo $D/deployer.sh preparer beta 0.1.0     # extrait le tag, construit les images, Trivy, extrait le front
sudo $D/deployer.sh publier beta 0.1.0      # migrations, démarrage, contrôle de santé, test de fumée
```

Au premier démarrage, PostgreSQL s'initialise (sommes de contrôle, collation ICU fr-FR, rôles
`pilot_app` et `pilot_supervision`). Initialiser ensuite les dépôts de sauvegarde :

```bash
P=/opt/pilot/beta/courant/pilot-v2/deploy
sudo $P/pilot.sh beta --profile sauvegarde run --rm --no-deps backup /opt/pilot/sauvegarde/sauvegarde-base.sh init
sudo $P/pilot.sh beta --profile sauvegarde run --rm --no-deps backup /opt/pilot/sauvegarde/sauvegarde-fichiers.sh init
sudo $P/backup/lancer-tache.sh beta base-complete
sudo $P/backup/lancer-tache.sh beta fichiers
sudo $P/backup/lancer-tache.sh beta export-logique
```

Tant que la stanza pgBackRest n'existe pas, l'archivage des WAL échoue (alerte
`ArchivageWalEnEchec`) : enchaîner ces commandes juste après la première publication.

Minuteries de sauvegarde (une instance par environnement) :

```bash
sudo cp $P/systemd/pilot-*@.service $P/systemd/pilot-*@.timer /etc/systemd/system/
sudo systemctl daemon-reload
for t in base-complete base-diff export-logique fichiers fichiers-menage test-restauration etat-wal; do
  sudo systemctl enable --now "pilot-$t@beta.timer"
done
systemctl list-timers 'pilot-*'
```

| Minuterie | Planification (heure de Paris) |
|---|---|
| `pilot-base-complete@` | dimanche 01:30 |
| `pilot-base-diff@` | lundi→samedi 01:30 |
| `pilot-export-logique@` | tous les jours 02:45 |
| `pilot-fichiers@` | toutes les heures à :17 |
| `pilot-fichiers-menage@` | dimanche 04:30 (rétention + contrôle) |
| `pilot-test-restauration@` | 1er dimanche du mois 05:00 |
| `pilot-etat-wal@` | toutes les 5 minutes (métriques d'archivage) |

Import des données V1 : voir `docs/08-rapport-migration-v1.md` (procédure de l'équipe
applicative) ; l'import se fait **en beta d'abord**, la V1 n'étant que lue.

### Recette technique de la beta (à cocher)

- [ ] `curl -sI https://pilot-beta.<domaine>/` depuis un poste autorisé : 200, en-têtes
  `strict-transport-security`, `content-security-policy`, `x-content-type-options` présents,
  pas d'en-tête `server`.
- [ ] Depuis une IP non autorisée : 403.
- [ ] Connexion Google Workspace avec un compte Jonas ; refus d'un compte extérieur au domaine.
- [ ] Dépôt d'un document ; dépôt du fichier de test antivirus **EICAR** refusé.
- [ ] `sudo $P/pilot.sh beta ps` : tous les services `healthy` (le worker n'a pas de sonde).
- [ ] Grafana via tunnel : `ssh -L 3000:127.0.0.1:3000 prenom.nom@10.66.66.1` puis
  `http://localhost:3000` (compte admin : secret `grafana_admin_password`).
- [ ] Alerte de test reçue par e-mail :
  `sudo $P/pilot.sh beta exec alertmanager amtool alert add alertname=AlerteTest severity=info --alertmanager.url=http://127.0.0.1:9093`
- [ ] `sudo $P/backup/lancer-tache.sh beta test-restauration` : code 0, rapport dans
  `/var/lib/pilot/beta/rapports/`.
- [ ] Sonde externe (Uptime Kuma) configurée sur `/api/health`.

---

## 7. Mise à jour d'une version

```bash
D=/opt/pilot/beta/depot/pilot-v2/deploy
sudo $D/deployer.sh preparer beta 0.2.0
sudo $D/deployer.sh publier beta 0.2.0
sudo $D/deployer.sh etat beta
```

`publier` enchaîne, sous verrou : contrôle des secrets → **point de restauration nommé**
`avant-0.2.0-<date>` + bascule de WAL → sauvegarde incrémentale (annulation si elle échoue) →
bascule du lien `courant` → migrations (`dist-api/migrate.mjs` si présent dans l'image) →
redémarrage des services dont la configuration a changé → attente de santé PostgreSQL et API →
bascule du front → test de fumée. En cas d'échec de santé : **retour automatique** à la version
précédente. Chaque étape est tracée dans `/var/log/pilot/beta/deploiements.log`.

Après une mise à jour, comparer les fichiers copiés hors release et les recopier s'ils ont changé :

```bash
diff -r /opt/pilot/beta/courant/pilot-v2/deploy/systemd /etc/systemd/system | grep pilot-
diff /opt/pilot/beta/courant/pilot-v2/deploy/monitoring/alertmanager.yml.example /etc/pilot/beta/supervision/alertmanager.yml
```

**Règle de migration « expansion / contraction »** (à respecter par les développeurs) : une
version ne fait que des migrations **additives** (nouvelles tables/colonnes, colonnes
facultatives) ; la suppression ou le renommage d'une colonne n'intervient qu'à la version
suivante, une fois l'ancienne version hors service. Ainsi le retour arrière du code reste
toujours possible sans toucher aux données.

---

## 8. Retour arrière

| Situation | Action | Perte de données |
|---|---|---|
| L'API ne démarre pas après `publier` | automatique (retour à la version précédente) | aucune |
| Régression fonctionnelle découverte après coup, migrations additives | `sudo $D/deployer.sh retour beta 0.1.0` | aucune |
| Migration défectueuse ayant abîmé des données | 1) `deployer.sh retour beta 0.1.0` 2) `sudo $P/backup/restaurer-base.sh beta --point avant-0.2.0-<date>` | **saisies faites depuis la mise à jour** (décision de Jonas) |
| Besoin d'examiner l'état d'avant sans rien écraser | `sudo $P/backup/restaurer-base.sh beta --point avant-0.2.0-<date> --cote` | aucune |

Le nom exact du point de restauration figure dans `deploiements.log` ; la liste des sauvegardes et
la plage restaurable s'obtiennent avec `restaurer-base.sh beta --info`. Détails :
`06-sauvegarde-restauration.md`.

---

## 9. Passage en production (après validation explicite)

Préalables : recette fonctionnelle de la beta **signée par Jonas**, test de restauration beta
réussi, plan de migration V1 validé (`08-rapport-migration-v1.md`), date de bascule annoncée.

1. Machine prod préparée comme la beta (§3 à §5) avec `PILOT_ENVS="prod"`, ses propres secrets,
   buckets et clés S3 — **aucun secret beta réutilisé**.
2. Promotion de **l'image exacte testée en beta** (pas de reconstruction) :
   ```bash
   # serveur beta
   sudo $D/deployer.sh exporter-image beta 1.0.0 /var/tmp/pilot-api-1.0.0.tar.zst
   # copie par le VPN (poste admin en relais), puis serveur prod :
   sudo $D/deployer.sh importer-image /var/tmp/pilot-api-1.0.0.tar.zst      # contrôle SHA-256
   sudo $D/deployer.sh preparer prod 1.0.0 --sans-construction
   sudo $D/deployer.sh publier prod 1.0.0
   ```
3. Initialisation des sauvegardes et minuteries `@prod` (§6), puis **sauvegarde complète** et
   **test de restauration** avant ouverture aux utilisateurs.
4. Migration définitive des données V1 (gel des saisies V1, import, contrôles de comptage).
5. Bascule DNS de l'adresse utilisée par les équipes ; la V1 reste accessible en lecture pendant
   la période convenue. **Retour arrière** : remettre l'ancien enregistrement DNS (TTL court).

---

## 10. Gestion et rotation des secrets

### 10.1 Principes

- Un secret = un **fichier** dans `/etc/pilot/<env>/secrets/` (root:10001, 0440, dossier 0700),
  monté par Docker en `/run/secrets/<nom>` ; jamais dans git, dans `pilot.env`, dans une image,
  dans une variable d'environnement ni dans un journal (vérifié pour l'initialisation PostgreSQL).
- Secrets **différents par environnement** ; écrire sans retour à la ligne final (`printf '%s'`).
- Modifier un secret **en place** (`printf '%s' "$v" > fichier`) : Docker monte le fichier, un
  remplacement par renommage (éditeur) ne serait pas vu par un conteneur déjà démarré.
- **Coffre Jonas** : gestionnaire de mots de passe d'entreprise (accès 2 personnes) **et**
  enveloppe scellée au coffre-fort contenant les secrets de reprise : `pgbackrest_cipher_pass`,
  `restic_password`, clés S3 **lecture seule**, clé privée age, mot de passe des disques hors ligne.
  Sans le serveur, ce sont les seules choses nécessaires pour tout reconstruire.
- Rotation **annuelle** des secrets applicatifs, **immédiate** au départ d'un administrateur
  ou au moindre doute ; chaque rotation est notée dans le registre d'exploitation.

### 10.2 Procédures par secret

`P=/opt/pilot/<env>/courant/pilot-v2/deploy` ; `S=/etc/pilot/<env>/secrets`.

| Secret | Rotation | Procédure |
|---|---|---|
| `pg_app_password` | annuelle | dans un shell root : 1) `printf '%s' "$(head -c 48 /dev/urandom \| base64 \| tr -d '\n/+=' \| cut -c1-48)" > $S/pg_app_password` (écriture en place) 2) SQL ci-dessous 3) `$P/pilot.sh <env> up -d --force-recreate api worker` |
| `pg_supervision_password` | annuelle | idem avec le rôle `pilot_supervision`, puis recréer `postgres-exporter` |
| `pg_superuser_password` | annuelle | idem avec le rôle `postgres` (connexions TCP de `postgres` refusées par `pg_hba.conf` ; accès local par socket uniquement) |
| `session_secret` | annuelle / incident | nouveau fichier, recréer `api worker` : **toutes les sessions sont fermées** (prévenir les utilisateurs) |
| `google_client_secret` | annuelle / incident | console Google Cloud > Identifiants > client OAuth : ajouter un secret, l'écrire, recréer `api`, puis désactiver l'ancien |
| `anthropic_api_key` | annuelle / incident | console Anthropic : nouvelle clé, l'écrire, recréer `api worker`, révoquer l'ancienne |
| `pgbackrest_s3_key(_secret)` | annuelle | manager OVH : nouvelles clés S3 pour l'utilisateur `pgbackrest-<env>` ; écrire ; **redémarrer `postgres`** (l'archivage WAL lit les clés au démarrage) dans une fenêtre de maintenance ; supprimer l'ancienne clé ; `lancer-tache.sh <env> base-incr` pour contrôle |
| `restic_s3_key(_secret)` | annuelle | idem pour `restic-<env>` ; pas de redémarrage (conteneurs jetables) ; contrôle `lancer-tache.sh <env> fichiers` |
| `pgbackrest_cipher_pass` | **non rotatif** | la clé chiffre le dépôt existant. Rotation = nouveau dépôt (nouveau chemin ou bucket) + `sauvegarde-base.sh init` + sauvegarde complète ; conserver l'ancien mot de passe au coffre jusqu'à l'expiration de l'ancien dépôt |
| `restic_password` | annuelle / incident | `sudo $P/pilot.sh <env> --profile sauvegarde run --rm --no-deps backup restic key add` (saisie interactive du nouveau), écrire le nouveau dans `$S/restic_password`, `… restic key list`, `… restic key remove <id-ancien>` ; mettre à jour le coffre et `restic-source.pass` du poste hors ligne |
| `grafana_admin_password` | annuelle | lu uniquement à la création de Grafana : écrire le nouveau fichier puis `sudo $P/pilot.sh <env> exec grafana sh -c 'grafana cli admin reset-admin-password --password-from-stdin < /run/secrets/grafana_admin_password'` |
| Clé age (exports) | tous les 2 ans / incident | nouvelle paire hors ligne ; `AGE_DESTINATAIRES` peut lister **deux** clés publiques pendant la transition ; **garder l'ancienne clé privée ≥ 13 mois** (rétention mensuelle restic de 12 mois) |
| Clés SSH / WireGuard des admins | départ / perte de poste | retirer `<compte>.pub` et le bloc `[Peer]`, relancer `durcissement.sh --appliquer --etapes comptes,ssh,wireguard`, verrouiller le compte (`usermod -L -e 1 <compte>`) |
| Certificats TLS | automatique | Caddy renouvelle seul ; alerte `CertificatExpireBientot` si le renouvellement échoue |

Changement d'un mot de passe de rôle PostgreSQL **sans qu'il apparaisse dans les journaux**
(`log_statement = 'ddl'` journaliserait la requête en clair) :

```bash
sudo $P/pilot.sh <env> exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres <<'SQL'
SET log_statement = 'none';
SET log_min_duration_statement = -1;
\set mdp `cat /run/secrets/pg_app_password`
ALTER ROLE pilot_app PASSWORD :'mdp';
SQL
```

---

## 11. Environnement de développement local

```bash
cd pilot-v2/deploy
cp env/dev.env.example dev-local/pilot.env          # dev-local/ est ignoré par git
# PILOT_DIR_FICHIERS doit être un chemin ABSOLU (volume Docker « bind »)
mkdir -p dev-local/secrets dev-local/fichiers && (cd dev-local/secrets && umask 077 && …)   # cf. §5.3, valeurs factices
PILOT_FICHIER_ENV=$PWD/dev-local/pilot.env PILOT_VERSION=dev ./pilot.sh dev up -d --build
```

Le dev publie sur `127.0.0.1` uniquement, sans archivage WAL ni sauvegarde distante, avec des
données **fictives** (jamais de copie de la production sur un poste).

---

## 12. Points d'intégration avec le code applicatif

Points d'accroche entre le déploiement et le code, vérifiés dans le code le 21/12/2026 :

| Point | Attendu par le déploiement |
|---|---|
| Construction | `npm ci && npm run build` produit `dist/index.html` (front) et `dist-api/server.mjs` (API) |
| Démarrage | `node dist-api/server.mjs` écoute `PORT=8080` ; `--worker` lance les traitements de fond |
| Santé | `GET /api/health` → 200 sans authentification (Docker, deployer, sondes) |
| Base | lit `DATABASE_URL` ; le mot de passe y est injecté par `docker/lancer.mjs` depuis `DATABASE_PASSWORD_FILE` |
| Migrations | vérifié : `server/node.ts` (`dbDir()`) lit d'abord `PILOT_MIGRATIONS_DIR=/app/db/migrations`, sinon `dist-api/../db`, soit `/app/db` dans l'image. `server/cli/migrate.ts` existe et est empaqueté en `dist-api/migrate.mjs` |
| Fichiers | écrit uniquement sous `FILES_DIR=/data/fichiers` (système de fichiers en lecture seule ailleurs) |
| Secrets | lit `GOOGLE_CLIENT_SECRET_FILE`. `SESSION_SECRET_FILE` et `ANTHROPIC_API_KEY_FILE` sont fournis par le compose mais **pas lus** par la V2 Beta : les sessions sont des jetons aléatoires stockés hachés en base (aucun secret de signature) et l'IA n'est pas encore branchée |
| Antivirus | `CLAMAV_HOST=clamav`, port 3310. **À régler au premier déploiement** : `StreamMaxLength` de clamd (≈ 100 Mo par défaut) à porter à 260 Mo pour couvrir `PILOT_TAILLE_MAX_DEPOT` (250 Mo). En attendant, un fichier refusé pour sa taille reste bloqué (`en_attente`, jamais diffusé hors de son déposant), la tâche passe en `echec` sans nouvel essai avec un motif lisible (test : `tests/api/antivirus.test.ts`) |
| Proxy | adresse client lue dans le premier élément de `X-Forwarded-For` posé par Caddy (Caddy ignore celui envoyé par le client tant qu'aucun `trusted_proxies` n'est déclaré) |
| Métriques | idéalement un compteur d'échecs d'authentification exposé à Prometheus (aujourd'hui l'alerte se fonde sur les codes 401/403 de Caddy) ; `/api/metrics` et `/api/interne/*` sont bloqués côté public |
