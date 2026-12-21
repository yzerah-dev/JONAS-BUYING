#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — durcissement d'un serveur OVHcloud (Debian 12 ou Ubuntu 24.04)
#
# À RELIRE AVANT EXÉCUTION. Par défaut, le script est en SIMULATION : il affiche ce qu'il
# ferait (commandes, fichiers et différences) sans rien modifier ni rien télécharger.
#
#   sudo ./durcissement.sh --conf /root/pilot-durcissement/durcissement.conf
#   sudo ./durcissement.sh --conf … --appliquer                 (toutes les étapes)
#   sudo ./durcissement.sh --conf … --appliquer --etapes ssh,parefeu
#   ./durcissement.sh --liste                                   (liste des étapes)
#
# Étapes (dans l'ordre) :
#   verifications  système supporté, paramètres, conflits (ufw, firewalld, docker.io)
#   paquets        outils de base (nftables, wireguard-tools, unattended-upgrades, auditd…)
#   fuseau         fuseau horaire + synchronisation NTP
#   sysctl         durcissement noyau/réseau (le routage IPv4 reste actif pour Docker/VPN)
#   journaux       journald persistant et borné, rotation des journaux Pilot
#   comptes        groupe pilot-admins, comptes nominatifs, clés SSH, sudo avec mot de passe,
#                  groupe pilot-secrets (gid 10001) pour les secrets Docker
#   ssh            clés uniquement, root interdit, groupe pilot-admins seul autorisé
#   mises-a-jour   mises à jour de sécurité automatiques (Docker exclu)
#   docker         Docker Engine + Compose depuis download.docker.com, daemon.json durci
#   arborescence   /etc/pilot, /srv/pilot, /var/lib/pilot, /var/log/pilot, /opt/pilot par env
#   wireguard      VPN d'administration (clé privée générée localement, jamais affichée)
#   crowdsec       détection (Caddy, SSH) + blocage iptables (INPUT et DOCKER-USER)
#   audit          règles auditd sur les fichiers sensibles
#   parefeu        nftables : table propre « inet pilot_filtre » (80/443 publics, SSH via VPN),
#                  avec ANNULATION AUTOMATIQUE si l'accès n'est pas confirmé
#
# Garde-fous :
#   - idempotent : relancer le script ne change que ce qui diffère de la cible ;
#   - toute version précédente d'un fichier modifié est copiée dans
#     /var/backups/pilot-durcissement/<horodatage>/ ;
#   - SSH n'est restreint que si au moins un administrateur est prêt (compte, clé, mot de passe) ;
#   - le pare-feu n'est rendu permanent qu'après confirmation depuis une NOUVELLE connexion ;
#   - aucune clé privée ni aucun mot de passe n'est affiché ou écrit dans le journal.
#
# Garder une console de secours ouverte pendant l'application : KVM/IPMI du manager OVHcloud
# (serveur dédié) ou console KVM (VPS), et le mode rescue OVHcloud en dernier recours.
# =============================================================================
set -euo pipefail
export LC_ALL=C.UTF-8 LANG=C.UTF-8
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
umask 022

ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE="simulation"
CONF=""
ETAPES_DEMANDEES=""
SANS_QUESTION=0
HORODATAGE="$(date +%Y%m%d-%H%M%S)"
DOSSIER_SAUVEGARDES="/var/backups/pilot-durcissement/$HORODATAGE"
TOUTES_ETAPES=(verifications paquets fuseau sysctl journaux comptes ssh mises-a-jour docker
	arborescence wireguard crowdsec audit parefeu)

# Empreintes des clés de signature des dépôts tiers (vérifiées avant installation).
EMPREINTE_DOCKER="9DC858229FC7DD38854AE2D88D81803C0EBFCD88"
EMPREINTE_CROWDSEC="6A89E3C2303A901A889971D3376ED5326E93CD0C"

GID_SECRETS=10001
UID_API=65532
FICHIER_SSH="/etc/ssh/sshd_config.d/05-pilot.conf"
FICHIER_REGLES_PAREFEU="/etc/pilot/parefeu/pilot-parefeu.nft"
UNITE_PAREFEU="/etc/systemd/system/pilot-parefeu.service"

# -----------------------------------------------------------------------------
# Affichage et utilitaires
# -----------------------------------------------------------------------------
journal() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }
info() { journal "  $*"; }
titre() { printf '\n===== %s =====\n' "$*"; }
alerte() { journal "ATTENTION : $*" >&2; }
mourir() {
	journal "ERREUR : $1" >&2
	exit "${2:-1}"
}
simulation() { [[ "$MODE" == "simulation" ]]; }
est_root() { [[ "$(id -u)" -eq 0 ]]; }
# Un terminal est-il réellement ouvrable (session interactive) ?
terminal_disponible() { { : </dev/tty; } 2>/dev/null; }

# executer <commande…> : affiche en simulation, exécute (et trace) sinon
executer() {
	if simulation; then
		printf '[simulation] %s\n' "$*"
		return 0
	fi
	journal "exécution : $*"
	"$@"
}

paquet_installe() {
	[[ "$(dpkg-query -W -f='${Status}' "$1" 2>/dev/null || true)" == "install ok installed" ]]
}

# sauvegarder_fichier <chemin> : copie l'existant dans le dossier de sauvegarde de ce passage
sauvegarder_fichier() {
	[[ -e "$1" ]] || return 0
	if ! { mkdir -p "$DOSSIER_SAUVEGARDES$(dirname "$1")" && cp -a "$1" "$DOSSIER_SAUVEGARDES$1"; }; then
		mourir "sauvegarde impossible de $1 : fichier NON modifié"
	fi
}

# ids_proprio <utilisateur:groupe> : forme numérique « uid:gid » (noms inconnus conservés)
ids_proprio() {
	local u="${1%%:*}" g="${1##*:}"
	[[ "$u" =~ ^[0-9]+$ ]] || u="$(id -u "$u" 2>/dev/null || echo "$u")"
	[[ "$g" =~ ^[0-9]+$ ]] || g="$(getent group "$g" 2>/dev/null | cut -d: -f3 || true)"
	echo "$u:${g:-${1##*:}}"
}

# ecrire_fichier <chemin> <mode> <propriétaire:groupe> [validateur]  (contenu sur stdin)
# N'écrit que si contenu, mode ou propriétaire diffèrent. Écriture atomique (fichier
# temporaire dans le même dossier puis renommage). Le validateur éventuel reçoit le chemin
# du fichier temporaire et doit réussir avant l'installation.
# Code retour : 0 = inchangé, 10 = modifié (ou modification simulée).
ecrire_fichier() {
	local cible="$1" mode="$2" proprio="$3" validateur="${4:-}" contenu actuel="" tmp
	contenu="$(cat)"
	[[ -e "$cible" ]] && actuel="$(stat -c '%a %u:%g' "$cible")"
	if [[ -f "$cible" ]] && diff -q <(printf '%s\n' "$contenu") "$cible" >/dev/null 2>&1 &&
		[[ "$actuel" == "${mode#0} $(ids_proprio "$proprio")" ]]; then
		info "inchangé : $cible"
		return 0
	fi
	if simulation; then
		printf '[simulation] écrire %s (mode %s, %s)%s\n' "$cible" "$mode" "$proprio" \
			"${validateur:+, validé par $validateur}"
		[[ -n "$actuel" ]] && printf '    droits actuels (uid:gid) : %s\n' "$actuel"
		diff -u --label "$cible (actuel)" --label "$cible (prévu)" \
			"$([[ -f "$cible" ]] && echo "$cible" || echo /dev/null)" <(printf '%s\n' "$contenu") |
			sed 's/^/    /' || true
		return 10
	fi
	# (set -e ne s'applique pas dans une fonction appelée avec « || » : contrôles explicites)
	mkdir -p "$(dirname "$cible")" || mourir "dossier impossible à créer pour $cible"
	tmp="$(mktemp "$(dirname "$cible")/.pilot-XXXXXX")" || mourir "fichier temporaire impossible pour $cible"
	if ! { printf '%s\n' "$contenu" >"$tmp" && chmod "$mode" "$tmp" && chown "$proprio" "$tmp"; }; then
		rm -f "$tmp"
		mourir "écriture impossible : $cible"
	fi
	if [[ -n "$validateur" ]] && ! "$validateur" "$tmp"; then
		rm -f "$tmp"
		mourir "validation refusée pour $cible ($validateur) : fichier NON installé"
	fi
	sauvegarder_fichier "$cible"
	mv -f "$tmp" "$cible" || mourir "installation impossible : $cible"
	info "écrit : $cible"
	return 10
}

# creer_dossier <chemin> <mode> <propriétaire:groupe> : crée ou corrige les droits (non récursif)
creer_dossier() {
	local chemin="$1" mode="$2" proprio="$3" actuel
	if [[ -d "$chemin" ]]; then
		actuel="$(stat -c '%a %u:%g' "$chemin")"
		[[ "$actuel" == "${mode#0} $(ids_proprio "$proprio")" ]] && return 0
		info "droits de $chemin : $actuel -> ${mode#0} $proprio"
		executer chmod "$mode" "$chemin"
		executer chown "$proprio" "$chemin"
	else
		executer install -d -m "$mode" -o "${proprio%%:*}" -g "${proprio##*:}" "$chemin"
	fi
}

# apt_installer <paquets…> : installe ceux qui manquent
apt_installer() {
	local manquants=() p
	for p in "$@"; do paquet_installe "$p" || manquants+=("$p"); done
	if ((${#manquants[@]} == 0)); then
		info "paquets déjà présents : $*"
		return 0
	fi
	executer env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${manquants[@]}"
}

# telecharger_cle <url> <empreinte> <destination> : clé de dépôt vérifiée avant installation
telecharger_cle() {
	local url="$1" empreinte="$2" destination="$3" tmp trouvee
	if simulation; then
		printf '[simulation] télécharger %s, vérifier l'"'"'empreinte %s, installer %s\n' "$url" "$empreinte" "$destination"
		return 0
	fi
	tmp="$(mktemp)"
	curl -fsSL --proto '=https' --tlsv1.2 "$url" -o "$tmp"
	trouvee="$(gpg --show-keys --with-colons "$tmp" 2>/dev/null | awk -F: '$1 == "fpr" { print $10; exit }')"
	if [[ "$trouvee" != "$empreinte" ]]; then
		rm -f "$tmp"
		mourir "empreinte inattendue pour $url : '$trouvee' (attendue $empreinte)"
	fi
	install -d -m 0755 "$(dirname "$destination")"
	install -m 0644 -o root -g root "$tmp" "$destination"
	rm -f "$tmp"
	info "clé de dépôt vérifiée et installée : $destination"
}

# -----------------------------------------------------------------------------
# Lecture des options et de la configuration
# -----------------------------------------------------------------------------
usage() { sed -n '3,40p' "$0" | sed 's/^# \{0,1\}//'; }

while [[ $# -gt 0 ]]; do
	case "$1" in
	--simulation) MODE="simulation" && shift ;;
	--appliquer) MODE="appliquer" && shift ;;
	--conf) CONF="${2:?--conf attend un fichier}" && shift 2 ;;
	--etapes) ETAPES_DEMANDEES="${2:?--etapes attend une liste}" && shift 2 ;;
	--oui) SANS_QUESTION=1 && shift ;;
	--liste) printf '%s\n' "${TOUTES_ETAPES[@]}" && exit 0 ;;
	-h | --help) usage && exit 0 ;;
	*) mourir "option inconnue : $1 (voir --help)" 64 ;;
	esac
done

if ! simulation && ! est_root; then
	mourir "--appliquer exige root (sudo)" 77
fi
if [[ -z "$CONF" ]]; then
	if simulation && [[ -f "$ICI/durcissement.conf.example" ]]; then
		CONF="$ICI/durcissement.conf.example"
		alerte "aucun --conf : simulation avec les valeurs d'EXEMPLE de $CONF"
	else
		mourir "indiquer le fichier de paramètres : --conf /root/pilot-durcissement/durcissement.conf" 64
	fi
fi
[[ -f "$CONF" ]] || mourir "fichier de paramètres introuvable : $CONF" 66
if ! simulation; then
	# Le fichier est exécuté par bash en root : il doit appartenir à root et n'être
	# modifiable par personne d'autre.
	[[ "$(stat -c '%U' "$CONF")" == "root" ]] || mourir "$CONF doit appartenir à root" 77
	((8#$(stat -c '%a' "$CONF") & 8#022)) && mourir "$CONF ne doit pas être modifiable par le groupe ou les autres" 77
fi
# shellcheck source=durcissement.conf.example
source "$CONF"

: "${PILOT_ENVS:?} ${ADMINS:?} ${CLES_ADMINS_DIR:?} ${SSH_PORT:?} ${WG_INTERFACE:?} ${WG_PORT:?}"
: "${WG_ADRESSE:?} ${WG_PAIRS_FICHIER:?} ${FUSEAU:?} ${REDEMARRAGE_AUTO:?} ${HEURE_REDEMARRAGE:?}"
: "${INSTALLER_CROWDSEC:?}"
IP_SECOURS_SSH="${IP_SECOURS_SSH:-}"
IPS_LISTE_BLANCHE="${IPS_LISTE_BLANCHE:-}"
DELAI_ANNULATION_PAREFEU="${DELAI_ANNULATION_PAREFEU:-180}"

if [[ -n "$ETAPES_DEMANDEES" ]]; then
	IFS=',' read -r -a ETAPES <<<"$ETAPES_DEMANDEES"
	for e in "${ETAPES[@]}"; do
		[[ " ${TOUTES_ETAPES[*]} " == *" $e "* ]] || mourir "étape inconnue : $e (voir --liste)" 64
	done
	# « verifications » est toujours exécutée en premier
	[[ " ${ETAPES[*]} " == *" verifications "* ]] || ETAPES=(verifications "${ETAPES[@]}")
else
	ETAPES=("${TOUTES_ETAPES[@]}")
fi

# shellcheck source=/dev/null
source /etc/os-release
DISTRIB="${ID:-inconnu}"
CODENAME="${VERSION_CODENAME:-inconnu}"

# -----------------------------------------------------------------------------
# Étape : vérifications préalables (lecture seule)
# -----------------------------------------------------------------------------
probleme() {
	# En simulation, un problème est signalé ; en application, il arrête le script.
	if simulation; then alerte "$*"; else mourir "$*" 78; fi
}

etape_verifications() {
	titre "Vérifications"
	est_root || alerte "simulation sans root : certaines vérifications sont partielles"
	case "$DISTRIB:$CODENAME" in
	debian:bookworm | ubuntu:noble) info "système supporté : $PRETTY_NAME" ;;
	*) probleme "système non validé : ${PRETTY_NAME:-inconnu} (attendu Debian 12 ou Ubuntu 24.04)" ;;
	esac
	[[ "$(dpkg --print-architecture 2>/dev/null)" =~ ^(amd64|arm64)$ ]] ||
		probleme "architecture non validée : $(dpkg --print-architecture 2>/dev/null)"

	# Paramètres : aucune valeur d'exemple ne doit rester
	local nom
	for nom in PILOT_ENVS ADMINS CLES_ADMINS_DIR WG_ADRESSE WG_PAIRS_FICHIER IP_SECOURS_SSH IPS_LISTE_BLANCHE; do
		[[ "${!nom}" == *CHANGE_ME* ]] && probleme "paramètre $nom non renseigné (CHANGE_ME) dans $CONF"
	done
	local env
	for env in $PILOT_ENVS; do
		[[ "$env" =~ ^(beta|prod)$ ]] || probleme "PILOT_ENVS : environnement inconnu '$env' (beta ou prod)"
	done
	local admin
	for admin in $ADMINS; do
		[[ "$admin" =~ ^[a-z][a-z0-9._-]{1,30}$ ]] || probleme "nom de compte invalide : '$admin'"
		[[ "$admin" =~ ^(root|admin|debian|ubuntu|pilot)$ ]] && probleme "compte nominatif attendu, pas '$admin'"
	done
	[[ "$SSH_PORT" =~ ^[0-9]{2,5}$ && "$WG_PORT" =~ ^[0-9]{2,5}$ ]] || probleme "SSH_PORT / WG_PORT invalides"
	[[ "$WG_ADRESSE" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$ ]] || probleme "WG_ADRESSE invalide : $WG_ADRESSE"
	[[ "$WG_INTERFACE" =~ ^[a-z][a-z0-9]{1,14}$ ]] || probleme "WG_INTERFACE invalide"
	[[ -f "/usr/share/zoneinfo/$FUSEAU" ]] || probleme "fuseau inconnu : $FUSEAU"
	[[ "$REDEMARRAGE_AUTO" =~ ^(oui|non)$ && "$INSTALLER_CROWDSEC" =~ ^(oui|non)$ ]] ||
		probleme "REDEMARRAGE_AUTO / INSTALLER_CROWDSEC : « oui » ou « non »"
	[[ "$HEURE_REDEMARRAGE" =~ ^[0-2][0-9]:[0-5][0-9]$ ]] || probleme "HEURE_REDEMARRAGE invalide (HH:MM)"
	if ! [[ "$DELAI_ANNULATION_PAREFEU" =~ ^[0-9]+$ ]] || ((DELAI_ANNULATION_PAREFEU < 60)); then
		probleme "DELAI_ANNULATION_PAREFEU : 60 secondes minimum"
	fi
	local ip
	for ip in $IP_SECOURS_SSH $IPS_LISTE_BLANCHE; do
		[[ "$ip" =~ ^[0-9a-fA-F:.]+(/[0-9]{1,3})?$ ]] || probleme "adresse IP invalide : '$ip'"
	done

	# Conflits connus
	if command -v ufw >/dev/null 2>&1 && est_root && grep -q '^Status: active' <<<"$(ufw status 2>/dev/null || true)"; then
		alerte "ufw est actif : l'étape parefeu refusera de s'appliquer (un seul gestionnaire de pare-feu)"
	fi
	systemctl is-active --quiet firewalld 2>/dev/null && alerte "firewalld est actif : l'étape parefeu refusera de s'appliquer"
	local p
	for p in docker.io docker-compose podman-docker containerd runc; do
		paquet_installe "$p" && alerte "paquet $p installé : l'étape docker refusera (désinstallation à décider par un administrateur)"
	done
	info "mode : $MODE ; environnements : $PILOT_ENVS ; administrateurs : $ADMINS"
}

# -----------------------------------------------------------------------------
# Étape : paquets de base
# -----------------------------------------------------------------------------
etape_paquets() {
	titre "Paquets de base"
	executer env DEBIAN_FRONTEND=noninteractive apt-get update
	# jq/zstd/git/curl/flock : utilisés par deployer.sh et les scripts de sauvegarde.
	apt_installer ca-certificates curl gnupg jq zstd git util-linux sudo openssh-server \
		nftables wireguard-tools unattended-upgrades apt-listchanges needrestart \
		auditd smartmontools logrotate
	if ! systemctl is-active --quiet chrony 2>/dev/null && ! paquet_installe chrony; then
		apt_installer systemd-timesyncd
	fi
}

# -----------------------------------------------------------------------------
# Étape : fuseau horaire et NTP
# -----------------------------------------------------------------------------
etape_fuseau() {
	titre "Fuseau horaire et heure"
	if [[ "$(timedatectl show -p Timezone --value 2>/dev/null || true)" != "$FUSEAU" ]]; then
		executer timedatectl set-timezone "$FUSEAU"
	else
		info "fuseau déjà $FUSEAU"
	fi
	if [[ "$(timedatectl show -p NTP --value 2>/dev/null || true)" != "yes" ]]; then
		executer timedatectl set-ntp true
	else
		info "synchronisation NTP active"
	fi
}

# -----------------------------------------------------------------------------
# Étape : sysctl
# -----------------------------------------------------------------------------
etape_sysctl() {
	titre "Paramètres noyau (sysctl)"
	local rc=0
	ecrire_fichier /etc/sysctl.d/90-pilot.conf 0644 root:root <<'EOF' || rc=$?
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
# Routage IPv4 : INDISPENSABLE à Docker et WireGuard, volontairement conservé.
net.ipv4.ip_forward = 1
# Pas de redirections ICMP ni de routage par la source
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.default.accept_redirects = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv6.conf.default.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv6.conf.all.accept_source_route = 0
net.ipv4.icmp_echo_ignore_broadcasts = 1
net.ipv4.icmp_ignore_bogus_error_responses = 1
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.log_martians = 1
# Informations noyau réservées à root, BPF non privilégié interdit
kernel.kptr_restrict = 2
kernel.dmesg_restrict = 1
kernel.unprivileged_bpf_disabled = 1
net.core.bpf_jit_harden = 2
kernel.yama.ptrace_scope = 1
kernel.sysrq = 0
# Protection des liens et fichiers dans les dossiers partagés, pas de core dump setuid
fs.protected_hardlinks = 1
fs.protected_symlinks = 1
fs.protected_fifos = 2
fs.protected_regular = 2
fs.suid_dumpable = 0
# PostgreSQL : limiter l'échange
vm.swappiness = 10
EOF
	((rc == 0 || rc == 10)) || return "$rc"
	((rc == 10)) && executer sysctl -p /etc/sysctl.d/90-pilot.conf
	return 0
}

# -----------------------------------------------------------------------------
# Étape : journaux
# -----------------------------------------------------------------------------
etape_journaux() {
	titre "Journalisation"
	local rc=0
	ecrire_fichier /etc/systemd/journald.conf.d/90-pilot.conf 0644 root:root <<'EOF' || rc=$?
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
# Journal système persistant (traces d'administration et de sécurité), taille bornée.
[Journal]
Storage=persistent
Compress=yes
SystemMaxUse=4G
SystemKeepFree=10G
MaxRetentionSec=1y
EOF
	((rc == 0 || rc == 10)) || return "$rc"
	creer_dossier /var/log/journal 2755 root:systemd-journal
	((rc == 10)) && executer systemctl restart systemd-journald
	rc=0
	ecrire_fichier /etc/logrotate.d/pilot 0644 root:root <<'EOF' || rc=$?
# Géré par deploy/ovh/durcissement.sh — journaux des déploiements Pilot
# (les journaux d'accès Caddy sont tournés par Caddy lui-même).
/var/log/pilot/*/deploiements.log {
	monthly
	rotate 24
	compress
	delaycompress
	missingok
	notifempty
	create 0640 root root
}
EOF
	((rc == 0 || rc == 10)) || return "$rc"
	return 0
}

# -----------------------------------------------------------------------------
# Étape : comptes administrateurs et groupes
# -----------------------------------------------------------------------------
valider_sudoers() { visudo -c -q -f "$1"; }

# Vérifie un fichier de clés publiques : types autorisés, RSA >= 3072 bits.
verifier_cles() {
	local fichier="$1" ligne bits type nb=0
	[[ -r "$fichier" ]] || return 1
	while IFS= read -r ligne; do
		[[ -z "$ligne" ]] && continue
		bits="$(awk '{ print $1 }' <<<"$ligne")"
		type="$(awk '{ print $NF }' <<<"$ligne")"
		case "$type" in
		"(ED25519)" | "(ED25519-SK)" | "(ECDSA-SK)" | "(ECDSA)") ;;
		"(RSA)") ((bits >= 3072)) || {
			alerte "$fichier : clé RSA de $bits bits refusée (3072 minimum)"
			return 1
		} ;;
		*)
			alerte "$fichier : type de clé refusé $type"
			return 1
			;;
		esac
		nb=$((nb + 1))
	done < <(ssh-keygen -l -f "$fichier" 2>/dev/null || true)
	((nb > 0))
}

etape_comptes() {
	titre "Comptes et groupes"
	# Groupe des administrateurs (seul autorisé en SSH, sudo avec mot de passe)
	getent group pilot-admins >/dev/null || executer groupadd pilot-admins
	# Groupe des secrets Docker : gid fixe, utilisé par docker-compose.yml (group_add)
	local existant
	existant="$(getent group "$GID_SECRETS" | cut -d: -f1 || true)"
	if [[ -z "$existant" ]]; then
		getent group pilot-secrets >/dev/null &&
			probleme "le groupe pilot-secrets existe avec un gid différent de $GID_SECRETS"
		executer groupadd -g "$GID_SECRETS" pilot-secrets
	elif [[ "$existant" != "pilot-secrets" ]]; then
		probleme "le gid $GID_SECRETS est déjà pris par le groupe '$existant'"
	else
		info "groupe pilot-secrets ($GID_SECRETS) présent"
	fi

	local admin cles foyer
	for admin in $ADMINS; do
		cles="$CLES_ADMINS_DIR/$admin.pub"
		if id "$admin" >/dev/null 2>&1; then
			[[ " $(id -nG "$admin") " == *" pilot-admins "* ]] || executer usermod -aG pilot-admins "$admin"
		else
			executer useradd --create-home --shell /bin/bash --groups pilot-admins \
				--comment "Administrateur Pilot" "$admin"
		fi
		if ! verifier_cles "$cles"; then
			probleme "clé(s) publique(s) absente(s) ou refusée(s) pour $admin : $cles"
			continue
		fi
		foyer="$(getent passwd "$admin" | cut -d: -f6 || true)"
		foyer="${foyer:-/home/$admin}"
		if id "$admin" >/dev/null 2>&1; then
			creer_dossier "$foyer/.ssh" 0700 "$admin:$admin"
			ecrire_fichier "$foyer/.ssh/authorized_keys" 0600 "$admin:$admin" <"$cles" || [[ $? == 10 ]]
		else
			printf '[simulation] installer %s dans %s/.ssh/authorized_keys (0600)\n' "$cles" "$foyer"
		fi
		# Mot de passe (pour sudo uniquement : SSH refuse les mots de passe).
		# Saisi par l'administrateur lui-même ; le script ne le voit jamais.
		if [[ "$(passwd -S "$admin" 2>/dev/null | awk '{ print $2 }')" != "P" ]]; then
			if simulation; then
				printf '[simulation] demander la saisie du mot de passe sudo de %s (passwd %s)\n' "$admin" "$admin"
			elif terminal_disponible && ((SANS_QUESTION == 0)); then
				journal "saisie du mot de passe sudo de $admin (à transmettre à l'intéressé par un canal sûr, à changer à la 1re connexion)"
				passwd "$admin" </dev/tty
			else
				alerte "$admin n'a pas de mot de passe : lancer « passwd $admin » (sinon sudo impossible)"
			fi
		fi
	done

	ecrire_fichier /etc/sudoers.d/pilot-admins 0440 root:root valider_sudoers <<'EOF' || [[ $? == 10 ]]
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
# Administrateurs nominatifs : sudo avec LEUR mot de passe, traces dans le journal système.
Defaults:%pilot-admins timestamp_timeout=5
Defaults:%pilot-admins use_pty
Defaults:%pilot-admins log_subcmds
%pilot-admins ALL=(ALL:ALL) ALL
EOF
}

# -----------------------------------------------------------------------------
# Étape : SSH
# -----------------------------------------------------------------------------
valider_sshd() {
	local essai rc=0
	essai="$(mktemp /etc/ssh/.pilot-essai-XXXXXX)"
	printf 'Include %s\nInclude /etc/ssh/sshd_config\n' "$1" >"$essai"
	sshd -t -f "$essai" || rc=$?
	rm -f "$essai"
	return "$rc"
}

# Un administrateur est « prêt » s'il a un compte membre de pilot-admins, une clé valide
# installée et un mot de passe (pour sudo). Sans cela, restreindre SSH couperait l'accès.
admins_prets() {
	local admin foyer n=0
	for admin in $ADMINS; do
		id "$admin" >/dev/null 2>&1 || continue
		[[ " $(id -nG "$admin") " == *" pilot-admins "* ]] || continue
		foyer="$(getent passwd "$admin" | cut -d: -f6)"
		verifier_cles "$foyer/.ssh/authorized_keys" 2>/dev/null || continue
		[[ "$(passwd -S "$admin" 2>/dev/null | awk '{ print $2 }')" == "P" ]] || continue
		n=$((n + 1))
	done
	echo "$n"
}

etape_ssh() {
	titre "SSH"
	command -v sshd >/dev/null 2>&1 || {
		probleme "sshd absent (étape paquets)"
		return 0
	}
	grep -qE '^\s*Include\s+/etc/ssh/sshd_config\.d/\*\.conf' /etc/ssh/sshd_config ||
		probleme "/etc/ssh/sshd_config n'inclut pas sshd_config.d/*.conf : le réglage Pilot serait ignoré"
	local prets sauvegarde
	prets="$(admins_prets)"
	if ((prets == 0)); then
		# En application : arrêt (restreindre SSH sans administrateur prêt couperait l'accès).
		probleme "aucun administrateur prêt (compte + clé + mot de passe) : SSH ne sera PAS restreint"
	else
		info "$prets administrateur(s) prêt(s)"
	fi
	local rc=0
	# Le premier réglage lu l'emporte dans sshd : « 05- » passe avant les fichiers de
	# l'hébergeur (ex. 50-cloud-init.conf qui réactive parfois les mots de passe).
	ecrire_fichier "$FICHIER_SSH" 0644 root:root valider_sshd <<EOF || rc=$?
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
# Accès : clés uniquement, comptes du groupe pilot-admins uniquement, root interdit.
# Le port n'est joignable que via WireGuard (et l'IP de secours éventuelle) : voir pare-feu.
Port $SSH_PORT
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
AuthenticationMethods publickey
PermitEmptyPasswords no
AllowGroups pilot-admins
MaxAuthTries 3
LoginGraceTime 30
MaxSessions 4
MaxStartups 10:30:60
ClientAliveInterval 300
ClientAliveCountMax 2
X11Forwarding no
AllowAgentForwarding no
# Tunnels locaux autorisés (accès Grafana/Prometheus via « ssh -L »), rien d'autre.
AllowTcpForwarding local
PermitTunnel no
GatewayPorts no
PermitUserEnvironment no
LogLevel VERBOSE
KexAlgorithms sntrup761x25519-sha512@openssh.com,curve25519-sha256,curve25519-sha256@libssh.org
Ciphers chacha20-poly1305@openssh.com,aes256-gcm@openssh.com,aes128-gcm@openssh.com
MACs hmac-sha2-512-etm@openssh.com,hmac-sha2-256-etm@openssh.com
EOF
	((rc == 0 || rc == 10)) || return "$rc"
	if ((rc == 10)) && ! simulation; then
		if ! sshd -t; then
			sauvegarde="$DOSSIER_SAUVEGARDES$FICHIER_SSH"
			if [[ -f "$sauvegarde" ]]; then cp -a "$sauvegarde" "$FICHIER_SSH"; else rm -f "$FICHIER_SSH"; fi
			mourir "configuration sshd invalide : réglage Pilot retiré, sshd NON rechargé"
		fi
		systemctl daemon-reload
		# Ubuntu 24.04 : sshd est activé par socket ; un changement de port passe par le socket.
		systemctl is-active --quiet ssh.socket 2>/dev/null && systemctl restart ssh.socket
		systemctl reload-or-restart ssh.service
		# Contrôle de la configuration effective
		local effectif
		effectif="$(sshd -T 2>/dev/null || true)"
		grep -qi '^passwordauthentication no' <<<"$effectif" || alerte "sshd -T : PasswordAuthentication n'est pas « no »"
		grep -qi '^permitrootlogin no' <<<"$effectif" || alerte "sshd -T : PermitRootLogin n'est pas « no »"
		journal "SSH rechargé. NE PAS fermer cette session : tester une NOUVELLE connexion avec un compte administrateur."
	fi
	return 0
}

# -----------------------------------------------------------------------------
# Étape : mises à jour automatiques
# -----------------------------------------------------------------------------
etape_mises_a_jour() {
	titre "Mises à jour de sécurité automatiques"
	local origines
	if [[ "$DISTRIB" == "debian" ]]; then
		# Debian : on remplace la liste par défaut (qui inclut les mises à jour de version
		# intermédiaire) par les seules mises à jour de sécurité.
		# shellcheck disable=SC2016 # ${distro_codename} est interprété par unattended-upgrades
		origines='#clear Unattended-Upgrade::Origins-Pattern;
Unattended-Upgrade::Origins-Pattern {
	"origin=Debian,codename=${distro_codename},label=Debian-Security";
	"origin=Debian,codename=${distro_codename}-security,label=Debian-Security";
};'
	else
		# Ubuntu : la configuration par défaut se limite déjà à -security (et ESM).
		origines='// Origines : configuration Ubuntu par défaut (-security, ESM), conservée.'
	fi
	local reboot="false"
	[[ "$REDEMARRAGE_AUTO" == "oui" ]] && reboot="true"
	ecrire_fichier /etc/apt/apt.conf.d/52pilot-unattended-upgrades 0644 root:root <<EOF || [[ $? == 10 ]]
// Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
$origines
// Docker est mis à jour manuellement, après lecture des notes de version (cf. docs/07).
Unattended-Upgrade::Package-Blacklist {
	"docker-ce";
	"docker-ce-cli";
	"containerd.io";
	"docker-buildx-plugin";
	"docker-compose-plugin";
};
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
Unattended-Upgrade::Automatic-Reboot "$reboot";
Unattended-Upgrade::Automatic-Reboot-Time "$HEURE_REDEMARRAGE";
Unattended-Upgrade::SyslogEnable "true";
EOF
	ecrire_fichier /etc/apt/apt.conf.d/21pilot-auto-upgrades 0644 root:root <<'EOF' || [[ $? == 10 ]]
// Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
APT::Periodic::Enable "1";
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
	# needrestart ne doit jamais redémarrer Docker/containerd de lui-même (arrêt de Pilot).
	ecrire_fichier /etc/needrestart/conf.d/90-pilot.conf 0644 root:root <<'EOF' || [[ $? == 10 ]]
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
$nrconf{override_rc}{qr(^(docker|containerd)\.service$)} = 0;
EOF
	if ! simulation; then
		apt-config dump >/dev/null || mourir "configuration apt invalide après modification"
		# Un fichier lu après le nôtre (image de conteneur, outil tiers) peut tout désactiver.
		local periodique
		periodique="$(apt-config dump | awk -F'"' '/^APT::Periodic::Enable /{ v = $2 } END { print v }')"
		[[ "$periodique" == "0" ]] &&
			alerte "APT::Periodic::Enable vaut 0 dans un autre fichier de /etc/apt/apt.conf.d : mises à jour automatiques INACTIVES"
		systemctl enable --now apt-daily.timer apt-daily-upgrade.timer
	else
		printf '[simulation] apt-config dump (contrôle) ; systemctl enable --now apt-daily.timer apt-daily-upgrade.timer\n'
	fi
}

# -----------------------------------------------------------------------------
# Étape : Docker
# -----------------------------------------------------------------------------
etape_docker() {
	titre "Docker Engine et Compose"
	local p
	for p in docker.io docker-compose podman-docker containerd runc; do
		paquet_installe "$p" && {
			probleme "paquet $p installé : conflit avec Docker CE (désinstallation à décider)"
			return 0
		}
	done
	telecharger_cle "https://download.docker.com/linux/$DISTRIB/gpg" "$EMPREINTE_DOCKER" /etc/apt/keyrings/docker.asc
	ecrire_fichier /etc/apt/sources.list.d/docker.sources 0644 root:root <<EOF || [[ $? == 10 ]]
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
Types: deb
URIs: https://download.docker.com/linux/$DISTRIB
Suites: $CODENAME
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
	executer env DEBIAN_FRONTEND=noninteractive apt-get update
	apt_installer docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
	local rc=0
	ecrire_fichier /etc/docker/daemon.json 0644 root:root <<'EOF' || rc=$?
{
  "log-driver": "local",
  "log-opts": { "max-size": "20m", "max-file": "5" },
  "live-restore": true,
  "userland-proxy": false,
  "no-new-privileges": true,
  "icc": false
}
EOF
	((rc == 0 || rc == 10)) || return "$rc"
	executer systemctl enable docker.service containerd.service
	if ((rc == 10)); then
		if ! simulation && [[ -n "$(docker ps -q 2>/dev/null || true)" ]]; then
			alerte "daemon.json modifié alors que des conteneurs tournent : redémarrer Docker dans une fenêtre de maintenance (systemctl restart docker ; live-restore conserve les conteneurs)"
		else
			executer systemctl restart docker.service
		fi
	fi
	# Les administrateurs ne sont PAS ajoutés au groupe docker (équivalent root) : sudo.
}

# -----------------------------------------------------------------------------
# Étape : arborescence Pilot
# -----------------------------------------------------------------------------
etape_arborescence() {
	titre "Arborescence Pilot"
	creer_dossier /etc/pilot 0755 root:root
	creer_dossier /srv/pilot 0755 root:root
	creer_dossier /var/lib/pilot 0755 root:root
	creer_dossier /var/log/pilot 0750 root:root
	creer_dossier /opt/pilot 0755 root:root
	local env
	for env in $PILOT_ENVS; do
		info "environnement $env"
		creer_dossier "/etc/pilot/$env" 0750 root:root
		creer_dossier "/etc/pilot/$env/secrets" 0700 root:root
		creer_dossier "/etc/pilot/$env/supervision" 0755 root:root
		creer_dossier "/srv/pilot/$env" 0755 root:root
		creer_dossier "/srv/pilot/$env/versions" 0755 root:root
		creer_dossier "/var/lib/pilot/$env" 0755 root:root
		# Documents GED/DAM : propriété de l'utilisateur non privilégié de l'API
		creer_dossier "/var/lib/pilot/$env/fichiers" 0750 "$UID_API:$UID_API"
		creer_dossier "/var/lib/pilot/$env/exports" 0700 root:root
		creer_dossier "/var/lib/pilot/$env/metriques" 0755 root:root
		creer_dossier "/var/lib/pilot/$env/rapports" 0750 root:root
		creer_dossier "/var/lib/pilot/$env/restauration" 0700 root:root
		creer_dossier "/var/log/pilot/$env" 0750 root:root
		creer_dossier "/var/log/pilot/$env/caddy" 0750 root:root
		creer_dossier "/opt/pilot/$env" 0755 root:root
		creer_dossier "/opt/pilot/$env/releases" 0755 root:root
	done
}

# -----------------------------------------------------------------------------
# Étape : WireGuard
# -----------------------------------------------------------------------------
verifier_pairs() {
	# Seules lignes admises : commentaires, [Peer], PublicKey, AllowedIPs, PersistentKeepalive.
	# (Une ligne PostUp/PreUp exécuterait une commande en root : refusée.)
	local fichier="$1" n=0 ligne
	[[ -r "$fichier" ]] || return 1
	while IFS= read -r ligne || [[ -n "$ligne" ]]; do
		case "$ligne" in
		"" | \#*) ;;
		"[Peer]") n=$((n + 1)) ;;
		*)
			[[ "$ligne" =~ ^PublicKey\ ?=\ ?[A-Za-z0-9+/]{43}=$ ||
				"$ligne" =~ ^AllowedIPs\ ?=\ ?[0-9a-fA-F.:/,\ ]+$ ||
				"$ligne" =~ ^PersistentKeepalive\ ?=\ ?[0-9]{1,4}$ ]] || {
				alerte "$fichier : ligne refusée : ${ligne%%=*}=…"
				return 1
			}
			;;
		esac
	done <"$fichier"
	((n > 0))
}

etape_wireguard() {
	titre "WireGuard (VPN d'administration)"
	local conf="/etc/wireguard/$WG_INTERFACE.conf" cle="/etc/wireguard/$WG_INTERFACE.key"
	if ! verifier_pairs "$WG_PAIRS_FICHIER"; then
		probleme "fichier des postes WireGuard absent ou invalide : $WG_PAIRS_FICHIER"
		return 0
	fi
	if [[ -f "$conf" ]] && ! grep -q 'Géré par deploy/ovh/durcissement.sh' "$conf"; then
		probleme "$conf existe et n'est pas géré par Pilot : non modifié (fusion manuelle)"
		return 0
	fi
	creer_dossier /etc/wireguard 0700 root:root
	if [[ ! -f "$cle" ]]; then
		if simulation; then
			printf '[simulation] générer la clé privée %s (0600, jamais affichée)\n' "$cle"
		else
			(umask 077 && wg genkey >"$cle")
			info "clé privée générée : $cle"
		fi
	fi
	local rc=0
	ecrire_fichier "$conf" 0600 root:root <<EOF || rc=$?
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
# La clé privée est dans $cle (0600) : elle n'apparaît jamais dans ce fichier.
[Interface]
Address = $WG_ADRESSE
ListenPort = $WG_PORT
PostUp = wg set %i private-key /etc/wireguard/%i.key
SaveConfig = false

# Postes administrateurs (source : $WG_PAIRS_FICHIER)
$(cat "$WG_PAIRS_FICHIER")
EOF
	((rc == 0 || rc == 10)) || return "$rc"
	if simulation; then
		printf '[simulation] systemctl enable --now wg-quick@%s (redémarrage si configuration modifiée)\n' "$WG_INTERFACE"
		return 0
	fi
	if ((rc == 10)) && systemctl is-active --quiet "wg-quick@$WG_INTERFACE"; then
		systemctl restart "wg-quick@$WG_INTERFACE"
	fi
	systemctl enable --now "wg-quick@$WG_INTERFACE"
	journal "clé PUBLIQUE du serveur (à mettre dans la configuration des postes) : $(wg pubkey <"$cle")"
	journal "point d'accès des postes : <IP publique du serveur>:$WG_PORT ; adresse VPN du serveur : ${WG_ADRESSE%/*}"
}

# -----------------------------------------------------------------------------
# Étape : CrowdSec
# -----------------------------------------------------------------------------
etape_crowdsec() {
	titre "CrowdSec"
	if [[ "$INSTALLER_CROWDSEC" != "oui" ]]; then
		info "désactivé (INSTALLER_CROWDSEC=non) : prévoir fail2ban ou équivalent"
		return 0
	fi
	telecharger_cle "https://packagecloud.io/crowdsec/crowdsec/gpgkey" "$EMPREINTE_CROWDSEC" \
		/etc/apt/keyrings/crowdsec.asc
	ecrire_fichier /etc/apt/sources.list.d/crowdsec.sources 0644 root:root <<EOF || [[ $? == 10 ]]
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2) — dépôt officiel CrowdSec
Types: deb
URIs: https://packagecloud.io/crowdsec/crowdsec/$DISTRIB
Suites: $CODENAME
Components: main
Signed-By: /etc/apt/keyrings/crowdsec.asc
EOF
	executer env DEBIAN_FRONTEND=noninteractive apt-get update
	apt_installer crowdsec
	# Le videur pare-feu s'enregistre automatiquement auprès de l'API locale à l'installation.
	apt_installer crowdsec-firewall-bouncer-iptables

	# Collections : Caddy (journaux JSON), SSH, Linux, scénarios HTTP génériques
	executer cscli hub update
	executer cscli collections install crowdsecurity/linux crowdsecurity/sshd crowdsecurity/caddy \
		crowdsecurity/base-http-scenarios crowdsecurity/http-cve

	local modifie=0 rc
	rc=0
	ecrire_fichier /etc/crowdsec/acquis.d/pilot-caddy.yaml 0644 root:root <<'EOF' || rc=$?
# Géré par deploy/ovh/durcissement.sh — journaux d'accès Caddy de chaque environnement
filenames:
  - /var/log/pilot/*/caddy/*.log
labels:
  type: caddy
EOF
	((rc == 10)) && modifie=1
	if [[ ! -f /var/log/auth.log ]]; then
		rc=0
		ecrire_fichier /etc/crowdsec/acquis.d/pilot-ssh-journal.yaml 0644 root:root <<'EOF' || rc=$?
# Géré par deploy/ovh/durcissement.sh — SSH via journald (pas de /var/log/auth.log)
source: journalctl
journalctl_filter:
  - "_SYSTEMD_UNIT=ssh.service"
labels:
  type: syslog
EOF
		((rc == 10)) && modifie=1
	fi
	if [[ -n "$IPS_LISTE_BLANCHE" ]]; then
		local ip contenu ips=() cidrs=()
		for ip in $IPS_LISTE_BLANCHE; do
			if [[ "$ip" == */* ]]; then cidrs+=("$ip"); else ips+=("$ip"); fi
		done
		contenu="$(
			echo "# Géré par deploy/ovh/durcissement.sh — IP de confiance Jonas, jamais bannies"
			echo "name: jonas/pilot-liste-blanche"
			echo 'description: "IP de confiance Jonas France (bureau, VPN d'"'"'administration)"'
			echo "whitelist:"
			echo '  reason: "IP de confiance Jonas"'
			if ((${#ips[@]})); then
				echo "  ip:"
				printf '    - "%s"\n' "${ips[@]}"
			fi
			if ((${#cidrs[@]})); then
				echo "  cidr:"
				printf '    - "%s"\n' "${cidrs[@]}"
			fi
		)"
		rc=0
		ecrire_fichier /etc/crowdsec/parsers/s02-enrich/pilot-liste-blanche.yaml 0644 root:root <<<"$contenu" || rc=$?
		((rc == 10)) && modifie=1
	fi
	# Blocage aussi sur DOCKER-USER : le trafic vers les ports publiés par Docker (80/443)
	# traverse FORWARD et non INPUT.
	rc=0
	ecrire_fichier /etc/crowdsec/bouncers/crowdsec-firewall-bouncer.yaml.local 0600 root:root <<'EOF' || rc=$?
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
iptables_chains:
  - INPUT
  - DOCKER-USER
EOF
	((rc == 10)) && modifie=1
	rc=0
	ecrire_fichier /etc/systemd/system/crowdsec-firewall-bouncer.service.d/pilot.conf 0644 root:root <<'EOF' || rc=$?
# Géré par deploy/ovh/durcissement.sh : la chaîne DOCKER-USER est créée par Docker
[Unit]
After=docker.service
Wants=docker.service
EOF
	((rc == 10)) && modifie=1
	if ((modifie)); then
		executer systemctl daemon-reload
		executer systemctl restart crowdsec.service
		executer systemctl restart crowdsec-firewall-bouncer.service
	fi
	executer systemctl enable crowdsec.service crowdsec-firewall-bouncer.service
	info "remarque : CrowdSec partage par défaut les signaux d'attaque (IP attaquantes) avec sa communauté (cf. docs/07)"
}

# -----------------------------------------------------------------------------
# Étape : auditd
# -----------------------------------------------------------------------------
etape_audit() {
	titre "Audit des fichiers sensibles (auditd)"
	local rc=0
	ecrire_fichier /etc/audit/rules.d/50-pilot.rules 0640 root:root <<'EOF' || rc=$?
## Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
## Consultation : ausearch -k <clé>   (ex. ausearch -k pilot_secrets -i)
-w /etc/pilot -p wa -k pilot_config
-w /etc/ssh/sshd_config -p wa -k ssh
-w /etc/ssh/sshd_config.d -p wa -k ssh
-w /etc/sudoers -p wa -k sudo
-w /etc/sudoers.d -p wa -k sudo
-w /etc/passwd -p wa -k identite
-w /etc/group -p wa -k identite
-w /etc/shadow -p wa -k identite
-w /etc/wireguard -p wa -k wireguard
-w /etc/docker -p wa -k docker
-w /usr/bin/docker -p x -k docker
-w /etc/pilot/parefeu -p wa -k parefeu
EOF
	((rc == 0 || rc == 10)) || return "$rc"
	executer systemctl enable --now auditd.service
	((rc == 10)) && executer augenrules --load
	return 0
}

# -----------------------------------------------------------------------------
# Étape : pare-feu nftables
# -----------------------------------------------------------------------------
regles_parefeu() {
	local v4="" v6="" ip ensembles="" regles_secours=""
	for ip in $IP_SECOURS_SSH; do
		if [[ "$ip" == *:* ]]; then v6+="${v6:+, }$ip"; else v4+="${v4:+, }$ip"; fi
	done
	if [[ -n "$v4" ]]; then
		ensembles+="	set secours_v4 {
		type ipv4_addr
		flags interval
		elements = { $v4 }
	}
"
		regles_secours+="		ip saddr @secours_v4 tcp dport $SSH_PORT accept
"
	fi
	if [[ -n "$v6" ]]; then
		ensembles+="	set secours_v6 {
		type ipv6_addr
		flags interval
		elements = { $v6 }
	}
"
		regles_secours+="		ip6 saddr @secours_v6 tcp dport $SSH_PORT accept
"
	fi
	cat <<EOF
#!/usr/sbin/nft -f
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2) — ne pas modifier à la main.
#
# Table PROPRE à Pilot : pas de « flush ruleset », les tables de Docker et de CrowdSec ne
# sont jamais touchées. Rechargement atomique : la table est recréée en une transaction.
# NB : les ports publiés par Docker (80/443 de Caddy) passent par PREROUTING/FORWARD et
# non par INPUT ; c'est pourquoi docker-compose.yml ne publie QUE 80/443 (et la supervision
# sur 127.0.0.1). Les règles 80/443 ci-dessous ne servent que si un service écoute sur l'hôte.
table inet pilot_filtre
delete table inet pilot_filtre

table inet pilot_filtre {
${ensembles}	chain entree {
		type filter hook input priority filter; policy drop;

		iif "lo" accept
		ct state established,related accept
		ct state invalid drop

		# ICMP indispensables (découverte de voisins IPv6, MTU, supervision OVHcloud)
		meta l4proto icmp icmp type { echo-request, destination-unreachable, time-exceeded, parameter-problem } limit rate 20/second accept
		meta l4proto ipv6-icmp icmpv6 type { echo-request, destination-unreachable, packet-too-big, time-exceeded, parameter-problem, nd-router-advert, nd-neighbor-solicit, nd-neighbor-advert, mld-listener-query } accept

		# DHCP (adressage fourni par OVHcloud sur certaines offres)
		udp sport 67 udp dport 68 accept
		udp sport 547 udp dport 546 accept

		# Web public (Caddy) : HTTP (ACME + redirection), HTTPS, HTTP/3
		tcp dport { 80, 443 } accept
		udp dport 443 accept

		# VPN d'administration
		udp dport $WG_PORT accept

		# SSH : uniquement à travers le VPN (et l'IP de secours éventuelle)
		iifname "$WG_INTERFACE" tcp dport $SSH_PORT accept
${regles_secours}
		# Refus journalisés (débit limité), puis politique « drop »
		limit rate 10/minute burst 20 packets log prefix "pilot-parefeu-refus: " level info
	}
}
EOF
}

etape_parefeu() {
	titre "Pare-feu (nftables, table inet pilot_filtre)"
	command -v nft >/dev/null 2>&1 || {
		probleme "nft absent (étape paquets)"
		return 0
	}
	if command -v ufw >/dev/null 2>&1 && est_root && grep -q '^Status: active' <<<"$(ufw status 2>/dev/null || true)"; then
		probleme "ufw est actif : désactiver ufw (décision administrateur) avant cette étape"
		return 0
	fi
	if systemctl is-active --quiet firewalld 2>/dev/null; then
		probleme "firewalld est actif : le désactiver (décision administrateur) avant cette étape"
		return 0
	fi
	if systemctl is-enabled --quiet nftables.service 2>/dev/null && grep -q 'flush ruleset' /etc/nftables.conf 2>/dev/null; then
		probleme "nftables.service est activé et /etc/nftables.conf commence par « flush ruleset » : au prochain démarrage il effacerait les règles de Docker et de CrowdSec. Désactiver nftables.service ou retirer cette ligne (décision administrateur)."
		return 0
	fi
	if ! ip link show "$WG_INTERFACE" >/dev/null 2>&1 && [[ -z "$IP_SECOURS_SSH" ]]; then
		if simulation; then
			alerte "interface $WG_INTERFACE absente : en application, l'étape wireguard doit la créer AVANT le pare-feu"
		else
			probleme "interface $WG_INTERFACE absente et aucune IP_SECOURS_SSH : SSH deviendrait injoignable"
			return 0
		fi
	fi

	local regles
	regles="$(regles_parefeu)"
	if est_root; then
		if nft -c -f <(printf '%s\n' "$regles") 2>/dev/null; then
			info "syntaxe des règles validée (nft -c)"
		else
			nft -c -f <(printf '%s\n' "$regles") || true
			probleme "règles nftables refusées par nft -c"
			return 0
		fi
	fi

	local rc=0
	ecrire_fichier "$FICHIER_REGLES_PAREFEU" 0640 root:root <<<"$regles" || rc=$?
	((rc == 0 || rc == 10)) || return "$rc"
	local rc_unite=0
	ecrire_fichier "$UNITE_PAREFEU" 0644 root:root <<EOF || rc_unite=$?
# Géré par deploy/ovh/durcissement.sh (Jonas Pilot V2)
[Unit]
Description=Pare-feu Jonas Pilot (table nftables inet pilot_filtre)
DefaultDependencies=no
After=local-fs.target
Before=network-pre.target
Wants=network-pre.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/nft -f $FICHIER_REGLES_PAREFEU
ExecReload=/usr/sbin/nft -f $FICHIER_REGLES_PAREFEU
# Arrêt explicite = serveur ouvert : à n'utiliser qu'en maintenance, depuis la console.
ExecStop=/usr/sbin/nft delete table inet pilot_filtre

[Install]
WantedBy=sysinit.target
EOF
	((rc_unite == 0 || rc_unite == 10)) || return "$rc_unite"

	local deja_actif=0
	nft list table inet pilot_filtre >/dev/null 2>&1 && deja_actif=1
	if ((rc == 0 && rc_unite == 0 && deja_actif)) && systemctl is-enabled --quiet pilot-parefeu.service 2>/dev/null; then
		info "pare-feu déjà en place et inchangé"
		return 0
	fi
	if simulation; then
		printf '[simulation] programmer l'"'"'annulation automatique dans %s s, charger les règles, demander confirmation depuis une NOUVELLE connexion, puis systemctl enable --now pilot-parefeu.service\n' "$DELAI_ANNULATION_PAREFEU"
		return 0
	fi
	if ! terminal_disponible || ((SANS_QUESTION)); then
		alerte "pare-feu : confirmation interactive obligatoire (terminal requis, sans --oui) ; règles écrites mais NON chargées"
		return 0
	fi

	# Annulation automatique : restaure la table précédente (ou supprime la table Pilot) si
	# personne ne confirme, même si cette session SSH est coupée.
	local precedent="$DOSSIER_SAUVEGARDES/parefeu-precedent.nft" annulation
	mkdir -p "$DOSSIER_SAUVEGARDES"
	if ((deja_actif)); then
		{
			echo "table inet pilot_filtre"
			echo "delete table inet pilot_filtre"
			nft list table inet pilot_filtre
		} >"$precedent"
		annulation="/usr/sbin/nft -f $precedent"
	else
		annulation="/usr/sbin/nft delete table inet pilot_filtre"
	fi
	# Le fichier de règles déjà réécrit est remis dans son état antérieur en cas d'annulation :
	# sinon un redémarrage chargerait des règles jamais confirmées (unité déjà activée).
	if ((rc == 10)); then
		if [[ -f "$DOSSIER_SAUVEGARDES$FICHIER_REGLES_PAREFEU" ]]; then
			annulation="cp -a $DOSSIER_SAUVEGARDES$FICHIER_REGLES_PAREFEU $FICHIER_REGLES_PAREFEU; $annulation"
		else
			annulation="rm -f $FICHIER_REGLES_PAREFEU; $annulation"
		fi
	fi
	systemctl stop pilot-parefeu-annulation.timer pilot-parefeu-annulation.service 2>/dev/null || true
	systemctl reset-failed pilot-parefeu-annulation.timer pilot-parefeu-annulation.service 2>/dev/null || true
	systemd-run --quiet --unit=pilot-parefeu-annulation --on-active="$DELAI_ANNULATION_PAREFEU" \
		--timer-property=AccuracySec=1s /bin/sh -c "$annulation"
	journal "annulation automatique programmée dans $DELAI_ANNULATION_PAREFEU s"
	nft -f "$FICHIER_REGLES_PAREFEU"
	journal "règles chargées. Ouvrir MAINTENANT une NOUVELLE connexion SSH via le VPN"
	journal "  (ssh <compte>@${WG_ADRESSE%/*}) dans un autre terminal, puis revenir ici."
	local reponse=""
	read -r -t $((DELAI_ANNULATION_PAREFEU - 15)) -p "Si la nouvelle connexion fonctionne, tapez CONSERVER : " reponse </dev/tty || true
	echo
	if [[ "$reponse" == "CONSERVER" ]]; then
		systemctl stop pilot-parefeu-annulation.timer 2>/dev/null || true
		systemctl daemon-reload
		systemctl enable --now pilot-parefeu.service
		journal "pare-feu conservé et rendu permanent (pilot-parefeu.service)"
	else
		/bin/sh -c "$annulation" || true
		systemctl stop pilot-parefeu-annulation.timer 2>/dev/null || true
		mourir "pas de confirmation : règles annulées, situation précédente restaurée"
	fi
}

# -----------------------------------------------------------------------------
# Déroulement
# -----------------------------------------------------------------------------
if ! simulation; then
	# Confirmation AVANT toute écriture (verrou et journal compris).
	if ((SANS_QUESTION == 0)); then
		terminal_disponible || mourir "pas de terminal pour confirmer : relancer depuis une session interactive (ou --oui, déconseillé)" 64
		echo "Étapes qui vont être APPLIQUÉES sur $(hostname -f 2>/dev/null || hostname) : ${ETAPES[*]}"
		reponse=""
		read -r -p "Tapez APPLIQUER pour continuer : " reponse </dev/tty || true
		[[ "$reponse" == "APPLIQUER" ]] || mourir "abandon (aucune modification)" 1
	fi
	exec 9>/run/pilot-durcissement.lock
	flock -n 9 || mourir "une autre exécution de durcissement.sh est en cours" 75
	mkdir -p /var/log/pilot && chmod 0750 /var/log/pilot
	JOURNAL_FICHIER="/var/log/pilot/durcissement-$HORODATAGE.log"
	exec > >(tee -a "$JOURNAL_FICHIER") 2>&1
	journal "journal : $JOURNAL_FICHIER ; sauvegardes des fichiers remplacés : $DOSSIER_SAUVEGARDES"
else
	journal "SIMULATION : aucune modification ne sera faite (ajouter --appliquer pour exécuter)."
fi

for etape in "${ETAPES[@]}"; do
	"etape_${etape//-/_}"
done

titre "Terminé"
if simulation; then
	journal "simulation terminée : relire les actions ci-dessus, puis relancer avec --appliquer."
else
	journal "application terminée. À faire ensuite : tester une nouvelle connexion SSH via le VPN,"
	journal "relancer deploy/ovh/audit-serveur.sh et joindre le rapport au dossier d'exploitation."
fi
