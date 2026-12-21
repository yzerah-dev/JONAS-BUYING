#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — audit EN LECTURE SEULE d'un serveur OVHcloud existant
#
# À lancer par l'administrateur Jonas sur le serveur :
#     sudo bash audit-serveur.sh                  (rapport complet)
#     bash audit-serveur.sh                       (sans sudo : rapport partiel)
#     sudo bash audit-serveur.sh --sortie /chemin/rapport.txt
#
# Garanties :
#   - AUCUNE modification du système : aucune installation, aucun redémarrage de service,
#     aucune écriture hors du fichier rapport (pas même « apt update ») ;
#   - AUCUN secret lu : pas de /etc/shadow, pas de clés privées (SSH, TLS, WireGuard),
#     pas de contenu de authorized_keys (seulement le nombre de clés), pas de variables
#     d'environnement de processus ni de fichiers .env ;
#   - chaque commande absente ou refusée est signalée, sans interrompre l'audit.
#
# Le rapport (texte) est à transmettre à l'équipe projet Pilot pour le dimensionnement
# et la préparation du durcissement. Il contient des adresses IP et noms de comptes :
# le transmettre par un canal interne Jonas (Google Drive restreint), pas par e-mail externe.
# =============================================================================
set -euo pipefail
export LC_ALL=C.UTF-8 LANG=C.UTF-8
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
umask 077

SORTIE=""
while [[ $# -gt 0 ]]; do
	case "$1" in
	--sortie) SORTIE="${2:-}" && shift 2 ;;
	-h | --help) sed -n '3,22p' "$0" | sed 's/^# \{0,1\}//' && exit 0 ;;
	*) echo "option inconnue : $1" >&2 && exit 64 ;;
	esac
done
SORTIE="${SORTIE:-./audit-$(hostname -s 2>/dev/null || echo serveur)-$(date +%Y%m%d-%H%M%S).txt}"
[[ -e "$SORTIE" ]] && { echo "le fichier $SORTIE existe déjà : choisir un autre nom (--sortie)" >&2 && exit 73; }

EST_ROOT=0
[[ "$(id -u)" -eq 0 ]] && EST_ROOT=1

exec 3>"$SORTIE"

ecrire() { printf '%s\n' "$*" >&3; }
section() {
	ecrire ""
	ecrire "=============================================================================="
	ecrire "== $*"
	ecrire "=============================================================================="
	printf '  - %s\n' "$*" >&2
}
# lancer "<libellé>" commande args… : exécute en lecture seule, capture sortie et erreurs
lancer() {
	local libelle="$1"
	shift
	ecrire "--- $libelle  [\$ $*]"
	if ! command -v "$1" >/dev/null 2>&1; then
		ecrire "(commande « $1 » absente)"
		return 0
	fi
	local code=0
	timeout 60 "$@" >&3 2>&1 || code=$?
	((code == 0)) || ecrire "(code retour $code)"
}
# lancer_root : uniquement si root, sinon mention explicite
lancer_root() {
	if ((EST_ROOT)); then
		lancer "$@"
	else
		ecrire "--- $1 : NON COLLECTÉ (relancer avec sudo)"
	fi
}

echo "Audit en lecture seule -> $SORTIE" >&2

section "Contexte de l'audit"
ecrire "Date           : $(date '+%Y-%m-%d %H:%M:%S %Z')"
ecrire "Nom d'hôte     : $(hostname -f 2>/dev/null || hostname)"
ecrire "Exécuté par    : $(id -un) (root : $([[ $EST_ROOT == 1 ]] && echo oui || echo non))"
ecrire "Version script : audit-serveur.sh Jonas Pilot V2"

section "Système d'exploitation et noyau"
lancer "Distribution" cat /etc/os-release
lancer "Noyau" uname -a
lancer "Virtualisation" systemd-detect-virt
lancer "Fuseau et synchronisation horaire" timedatectl
lancer "Démarrage / disponibilité" uptime
lancer "Dernier démarrage" who -b
if [[ -f /var/run/reboot-required ]]; then
	ecrire "!!! Redémarrage requis (/var/run/reboot-required présent)"
	[[ -r /var/run/reboot-required.pkgs ]] && cat /var/run/reboot-required.pkgs >&3
else
	ecrire "Pas de redémarrage en attente signalé."
fi

section "Processeur et mémoire"
lancer "CPU" lscpu
lancer "Mémoire" free -h
lancer "Swap" swapon --show
lancer "Charge (load average)" cat /proc/loadavg
ecrire "--- Processus les plus consommateurs (CPU ; nom seul, jamais les arguments)"
ps -eo pid,user,%cpu,%mem,rss,comm --sort=-%cpu 2>/dev/null | head -n 15 >&3 || true

section "Disques, partitions, espace, RAID"
lancer "Périphériques bloc" lsblk -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINTS,ROTA,MODEL,SERIAL
lancer "Espace disque" df -hT -x tmpfs -x devtmpfs -x overlay -x squashfs
lancer "Inodes" df -i -x tmpfs -x devtmpfs -x overlay -x squashfs
ecrire "--- Montages (/etc/fstab, identifiants éventuels masqués)"
sed -E 's/(pass(word)?|credentials|username|user)=[^,[:space:]]*/\1=***/Ig' /etc/fstab >&3 2>&1 || ecrire "(illisible)"
if [[ -r /proc/mdstat ]]; then
	lancer "RAID logiciel (mdstat)" cat /proc/mdstat
fi
if ((EST_ROOT)) && command -v mdadm >/dev/null 2>&1; then
	for md in /dev/md[0-9]* /dev/md/*; do
		[[ -b "$md" ]] && lancer "Détail RAID $md" mdadm --detail "$md"
	done
fi
lancer_root "LVM (volumes physiques)" pvs
lancer_root "LVM (volumes logiques)" lvs
if ((EST_ROOT)) && command -v smartctl >/dev/null 2>&1; then
	for d in $(lsblk -dno NAME,TYPE | awk '$2 == "disk" { print $1 }'); do
		lancer "SMART /dev/$d (santé)" smartctl -H "/dev/$d"
	done
else
	ecrire "--- SMART : non collecté (smartmontools absent ou pas de sudo)"
fi
[[ -d /var/lib/docker ]] && lancer_root "Taille de /var/lib/docker" du -sh /var/lib/docker

section "Réseau"
lancer "Interfaces et adresses" ip -br address
lancer "Routes IPv4" ip route
lancer "Routes IPv6" ip -6 route
lancer "Résolution DNS" cat /etc/resolv.conf
lancer "Netplan / interfaces (configuration)" ls -la /etc/netplan /etc/network/interfaces.d 2>/dev/null

section "Ports en écoute et services exposés"
lancer_root "Ports TCP/UDP en écoute (avec processus)" ss -tulpn
((EST_ROOT)) || lancer "Ports TCP/UDP en écoute (sans processus)" ss -tuln

section "Services"
lancer "Services actifs" systemctl list-units --type=service --state=running --no-pager --no-legend
lancer "Services en échec" systemctl --failed --no-pager --no-legend
lancer "Services activés au démarrage" systemctl list-unit-files --type=service --state=enabled --no-pager --no-legend
lancer "Minuteries (timers)" systemctl list-timers --all --no-pager

section "Pare-feu et protections"
lancer_root "nftables (jeu de règles)" nft list ruleset
lancer_root "iptables (règles)" iptables -S
lancer_root "ip6tables (règles)" ip6tables -S
lancer_root "UFW" ufw status verbose
for s in nftables ufw firewalld fail2ban crowdsec crowdsec-firewall-bouncer wg-quick@wg0 apparmor auditd unattended-upgrades; do
	ecrire "Service $s : $(systemctl is-enabled "$s" 2>/dev/null || echo absent) / $(systemctl is-active "$s" 2>/dev/null || echo inactif)"
done
lancer_root "AppArmor" aa-status --enabled
lancer_root "Fail2ban (prisons)" fail2ban-client status
lancer_root "CrowdSec (bouncers)" cscli bouncers list
lancer "WireGuard présent ?" wg --version
lancer_root "WireGuard (interfaces, SANS clés privées)" wg show all endpoints

section "SSH (configuration effective, aucune clé lue)"
if ! command -v sshd >/dev/null 2>&1 && [[ ! -x /usr/sbin/sshd ]]; then
	ecrire "--- serveur OpenSSH (sshd) absent"
elif ((EST_ROOT)); then
	ecrire "--- Paramètres effectifs (sshd -T, filtrés)"
	sshd -T 2>&3 | grep -Ei '^(port|listenaddress|permitrootlogin|passwordauthentication|kbdinteractiveauthentication|challengeresponseauthentication|pubkeyauthentication|authenticationmethods|permitemptypasswords|usepam|x11forwarding|allowtcpforwarding|allowagentforwarding|maxauthtries|logingracetime|allowusers|allowgroups|denyusers|denygroups|clientaliveinterval|ciphers|macs|kexalgorithms|hostkeyalgorithms) ' >&3 || true
else
	ecrire "--- sshd -T : NON COLLECTÉ (relancer avec sudo) ; fichiers de configuration :"
	grep -hEi '^\s*(port|permitrootlogin|passwordauthentication|pubkeyauthentication|kbdinteractiveauthentication)' \
		/etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf >&3 2>/dev/null || true
fi
lancer "Fichiers de configuration SSH additionnels" ls -la /etc/ssh/sshd_config.d
ecrire "--- Nombre de clés autorisées par compte (contenu NON lu)"
while IFS=: read -r nom _ uid _ _ home shell; do
	[[ "$shell" =~ (nologin|false|sync|halt|shutdown)$ ]] && continue
	fichier="$home/.ssh/authorized_keys"
	if [[ -r "$fichier" ]]; then
		ecrire "  $nom (uid $uid) : $({ grep -cvE '^\s*(#|$)' "$fichier" 2>/dev/null || true; }) clé(s)"
	elif [[ -e "$fichier" ]]; then
		ecrire "  $nom (uid $uid) : fichier présent, non lisible sans sudo"
	fi
done </etc/passwd

section "Comptes et privilèges"
ecrire "--- Comptes disposant d'un shell de connexion"
awk -F: '$7 !~ /(nologin|false|sync|halt|shutdown)$/ { printf "  %-20s uid=%-6s home=%-25s shell=%s\n", $1, $3, $6, $7 }' /etc/passwd >&3
ecrire "--- Comptes d'uid 0 : $(awk -F: '$3 == 0 { print $1 }' /etc/passwd | tr '\n' ' ')"
lancer "Membres des groupes sudo / admin / wheel / docker" getent group sudo admin wheel docker
lancer_root "Règles sudoers additionnelles (noms de fichiers)" ls -la /etc/sudoers.d
lancer "Dernières connexions" last -n 20 -a
lancer_root "Dernières connexions refusées" lastb -n 20 -a

section "Mises à jour"
ecrire "--- Dernière mise à jour des listes apt : $(stat -c '%y' /var/lib/apt/lists 2>/dev/null || echo inconnue)"
ecrire "    (les listes ne sont PAS rafraîchies par l'audit : le résultat peut être incomplet)"
lancer "Paquets pouvant être mis à jour" apt list --upgradable
lancer "Simulation de mise à niveau (aucune installation)" apt-get -s -o Debug::NoLocking=1 upgrade
lancer "Configuration des mises à jour automatiques" cat /etc/apt/apt.conf.d/20auto-upgrades
lancer "Historique récent des mises à jour automatiques" tail -n 20 /var/log/unattended-upgrades/unattended-upgrades.log

section "Docker"
if command -v docker >/dev/null 2>&1; then
	lancer "Version" docker version
	lancer_root "Informations moteur" docker info
	lancer_root "Conteneurs" docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'
	lancer_root "Volumes" docker volume ls
	lancer_root "Réseaux" docker network ls
	lancer_root "Espace utilisé" docker system df
	if [[ -r /etc/docker/daemon.json ]]; then
		ecrire "--- /etc/docker/daemon.json (lignes pouvant contenir un secret masquées)"
		grep -viE 'pass|secret|token|key|auth' /etc/docker/daemon.json >&3 || true
	fi
	lancer "Docker Compose" docker compose version
else
	ecrire "Docker : ABSENT"
fi

section "Journalisation et surveillance"
lancer "journald : espace utilisé" journalctl --disk-usage
lancer "journald : configuration persistante ?" ls -ld /var/log/journal
lancer "Agents de supervision OVH / tiers présents" systemctl list-units --type=service --no-pager --no-legend '*rtm*' '*noderig*' '*beamium*' '*zabbix*' '*node_exporter*' '*netdata*'

section "Synthèse automatique (points d'attention)"
alertes=0
attention() {
	ecrire "  [!] $*"
	alertes=$((alertes + 1))
}
if ((EST_ROOT)) && command -v sshd >/dev/null 2>&1; then
	config_ssh="$(sshd -T 2>/dev/null || true)"
	grep -qi '^passwordauthentication yes' <<<"$config_ssh" && attention "SSH accepte les mots de passe (PasswordAuthentication yes)"
	grep -qiE '^permitrootlogin (yes|without-password|prohibit-password)' <<<"$config_ssh" &&
		attention "SSH autorise la connexion root ($(grep -i '^permitrootlogin' <<<"$config_ssh"))"
	grep -qi '^port 22$' <<<"$config_ssh" && ecrire "  [i] SSH sur le port 22 (sera restreint au VPN WireGuard)"
fi
[[ -f /var/run/reboot-required ]] && attention "redémarrage en attente"
command -v docker >/dev/null 2>&1 || ecrire "  [i] Docker absent (installé par durcissement.sh)"
systemctl is-active --quiet unattended-upgrades 2>/dev/null || attention "mises à jour de sécurité automatiques inactives"
systemctl is-active --quiet crowdsec 2>/dev/null || systemctl is-active --quiet fail2ban 2>/dev/null || attention "ni CrowdSec ni fail2ban actifs"
if ((EST_ROOT)); then
	nb_regles=$(nft list ruleset 2>/dev/null | grep -c 'policy drop' || true)
	((nb_regles > 0)) || attention "aucune politique de pare-feu « drop » détectée (nftables)"
	nb_ports=$(ss -tlnH 2>/dev/null | awk '{print $4}' | grep -vcE '^(127\.|\[::1\]|::1)' || true)
	command -v ss >/dev/null 2>&1 &&
		ecrire "  [i] ports TCP en écoute hors boucle locale : $nb_ports (cible : 80, 443 ; SSH via WireGuard)"
fi
utilisation=$(df --output=pcent / | tail -n 1 | tr -dc '0-9')
((utilisation < 80)) || attention "partition racine remplie à ${utilisation} %"
ecrire "Total des points d'attention : $alertes"

ecrire ""
ecrire "Fin de l'audit : $(date '+%Y-%m-%d %H:%M:%S %Z')"
exec 3>&-
echo "Rapport écrit : $SORTIE ($(wc -l <"$SORTIE") lignes). Aucune modification n'a été faite." >&2
