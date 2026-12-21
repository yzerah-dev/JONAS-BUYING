#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — copie HORS LIGNE mensuelle (le « 1 » hors site déconnecté du 3-2-1)
#
# S'exécute : sur un poste ou NAS Linux de Jonas (PAS sur le serveur), disque USB ou
# partage NAS monté. Deux disques en rotation recommandés (un au coffre, un en service).
#
#   copie-hors-ligne.sh --destination /media/pilot-hors-ligne [--env prod]
#                       [--conf /etc/pilot-hors-ligne/prod.conf] [--identite-age FICHIER]
#                       [--sans-base]
#
# Contenu copié :
#   1. le dépôt restic (fichiers DAM/GED + exports logiques chiffrés age) -> <dest>/<env>/restic
#      via « restic copy » vers un dépôt local chiffré par SON PROPRE mot de passe ;
#   2. le dépôt pgBackRest (déjà chiffré AES-256) -> <dest>/<env>/pgbackrest, par rclone ;
#   3. un manifeste daté (instantanés, tailles, empreintes) -> <dest>/<env>/MANIFESTE-<date>.txt
# Contrôles : restic check du dépôt local (lecture de 10 % des données) ; si --identite-age
# est fourni (clé privée age sur support amovible), le dernier export logique est déchiffré
# et sa table des matières lue par pg_restore (preuve qu'il est exploitable).
#
# Fichier de configuration (droits 0600, AUCUNE clé d'écriture : clés S3 en LECTURE SEULE) :
#   RESTIC_REPOSITORY=s3:https://s3.sbg.io.cloud.ovh.net/<bucket>/restic
#   RESTIC_PASSWORD_FILE=/etc/pilot-hors-ligne/restic-source.pass
#   AWS_ACCESS_KEY_ID=...            (utilisateur S3 lecture seule)
#   AWS_SECRET_ACCESS_KEY=...
#   COPIE_PASSWORD_FILE=/etc/pilot-hors-ligne/restic-copie.pass   (mot de passe du dépôt hors ligne)
#   RCLONE_SOURCE_BASE=ovh-gra:<bucket-pgbackrest>/pilot-prod     (remote rclone lecture seule)
# Prérequis : restic ≥ 0.16, rclone, jq ; pg_restore et age pour la vérification facultative.
# =============================================================================
set -euo pipefail
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PILOT_SCRIPT="copie-hors-ligne"
# shellcheck source=commun.sh
source "$ICI/commun.sh"

DESTINATION=""
ENVIRONNEMENT=prod
CONF=""
IDENTITE=""
AVEC_BASE=1
while [[ $# -gt 0 ]]; do
	case "$1" in
	--destination) DESTINATION="${2:-}" && shift 2 ;;
	--env) ENVIRONNEMENT="${2:-}" && shift 2 ;;
	--conf) CONF="${2:-}" && shift 2 ;;
	--identite-age) IDENTITE="${2:-}" && shift 2 ;;
	--sans-base) AVEC_BASE=0 && shift ;;
	*) sed -n '8,11p' "$0" >&2 && exit 64 ;;
	esac
done
CONF="${CONF:-/etc/pilot-hors-ligne/$ENVIRONNEMENT.conf}"
[[ -n "$DESTINATION" ]] || mourir "--destination obligatoire" 64
[[ -r "$CONF" ]] || mourir "configuration illisible : $CONF" 66
[[ "$(stat -c '%a' "$CONF")" =~ ^[0-7]00$ ]] || mourir "$CONF doit être en 0600 (contient des clés)" 78
# shellcheck disable=SC1090
source "$CONF"
export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY

exiger_commande restic jq sha256sum
exiger_variable RESTIC_REPOSITORY RESTIC_PASSWORD_FILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY COPIE_PASSWORD_FILE
((AVEC_BASE == 0)) || { exiger_commande rclone && exiger_variable RCLONE_SOURCE_BASE; }

mountpoint -q "$DESTINATION" || alerte "$DESTINATION n'est pas un point de montage : est-ce bien le disque externe ?"
[[ -d "$DESTINATION" && -w "$DESTINATION" ]] || mourir "destination absente ou non inscriptible : $DESTINATION"
CIBLE="$DESTINATION/$ENVIRONNEMENT"
mkdir -p "$CIBLE"
DATE="$(date +%Y%m%d-%H%M%S)"
MANIFESTE="$CIBLE/MANIFESTE-$DATE.txt"
exec > >(tee -a "$MANIFESTE") 2>&1
debut=$SECONDS

info "copie hors ligne « $ENVIRONNEMENT » vers $CIBLE — espace libre : $(df -h --output=avail "$DESTINATION" | tail -n 1 | tr -d ' ')"

# --- 1. Dépôt restic ------------------------------------------------------------------------
LOCAL="$CIBLE/restic"
if [[ ! -f "$LOCAL/config" ]]; then
	info "création du dépôt local (paramètres de découpage identiques : déduplication efficace)"
	restic init --repo "$LOCAL" --password-file "$COPIE_PASSWORD_FILE" \
		--from-repo "$RESTIC_REPOSITORY" --from-password-file "$RESTIC_PASSWORD_FILE" --copy-chunker-params
fi
info "copie des instantanés restic manquants"
restic copy --repo "$LOCAL" --password-file "$COPIE_PASSWORD_FILE" \
	--from-repo "$RESTIC_REPOSITORY" --from-password-file "$RESTIC_PASSWORD_FILE" --tag pilot
info "contrôle du dépôt local (lecture de 10 % des données)"
restic check --repo "$LOCAL" --password-file "$COPIE_PASSWORD_FILE" --read-data-subset=10%
echo "--- Instantanés présents sur le support :"
restic snapshots --repo "$LOCAL" --password-file "$COPIE_PASSWORD_FILE" --compact

# --- 2. Dépôt pgBackRest (chiffré) --------------------------------------------------------------
if ((AVEC_BASE)); then
	info "miroir du dépôt pgBackRest (chiffré AES-256, illisible sans la phrase secrète)"
	rclone sync --checksum --transfers 4 "$RCLONE_SOURCE_BASE" "$CIBLE/pgbackrest"
	rclone check --one-way "$RCLONE_SOURCE_BASE" "$CIBLE/pgbackrest"
	echo "--- Dépôt pgBackRest : $(du -sh "$CIBLE/pgbackrest" | cut -f1)"
fi

# --- 3. Vérification facultative du dernier export logique ------------------------------------
if [[ -n "$IDENTITE" ]]; then
	exiger_commande age pg_restore
	travail="$(mktemp -d)"
	trap 'rm -rf "$travail"' EXIT
	dernier="$(restic ls --repo "$LOCAL" --password-file "$COPIE_PASSWORD_FILE" --json --recursive latest /donnees/exports |
		jq -r 'select(.type == "file") | .path' | grep '\.dump\.age$' | sort | tail -n 1)"
	if [[ -n "$dernier" ]]; then
		restic restore --repo "$LOCAL" --password-file "$COPIE_PASSWORD_FILE" latest \
			--target "$travail" --include "$dernier"
		nb="$(age -d -i "$IDENTITE" "$travail$dernier" | pg_restore --list | grep -c ' TABLE DATA ' || true)"
		((nb > 0)) || mourir "export logique illisible ou vide : $dernier"
		info "export logique $(basename "$dernier") déchiffré et lisible : $nb tables de données"
	else
		alerte "aucun export logique trouvé dans le dernier instantané"
	fi
fi

{
	echo "--- Empreintes de contrôle :"
	sha256sum "$LOCAL/config"
	echo "Copie terminée le $(date '+%d/%m/%Y à %H:%M') en $(duree_lisible $((SECONDS - debut)))"
}
sync
info "TERMINÉ. Démonter le support (umount $DESTINATION), le débrancher et le ranger au coffre."
