#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — restauration des fichiers (DAM/GED) et des exports logiques (restic)
# S'exécute : côté HÔTE, en root ; la restauration a lieu dans le conteneur jetable « restauration ».
#
#   restaurer-fichiers.sh <env> --lister
#   restaurer-fichiers.sh <env> [--instantane ID | --date "AAAA-MM-JJ HH:MM"] [--chemin CHEMIN]... [--en-place] [--oui]
#
#   --lister          liste les instantanés disponibles (horaires sur 48 h, quotidiens sur 35 j…)
#   --instantane ID   instantané précis (défaut : le plus récent)
#   --date D          le dernier instantané ANTÉRIEUR ou égal à D (heure locale du serveur)
#   --chemin C        chemin RELATIF dans le dossier des fichiers (répétable) ; défaut : tout
#                     ex. --chemin articles/12345   ou   --chemin exports (exports logiques chiffrés)
#   (défaut)          restauration SANS ÉCRASEMENT dans /var/lib/pilot/<env>/restauration/fichiers-<date>/
#                     -> l'administrateur contrôle puis replace les fichiers voulus
#   --en-place        écrit directement dans le volume des fichiers (reconstruction après perte du
#                     serveur ou du disque) ; api et worker sont arrêtés pendant l'opération
#
# Procédures détaillées : docs/06-sauvegarde-restauration.md
# =============================================================================
set -euo pipefail
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PILOT_SCRIPT="restaurer-fichiers"
# shellcheck source=commun.sh
source "$ICI/commun.sh"

usage() {
	sed -n '5,19p' "$0" | sed 's/^# \{0,1\}//' >&2
	exit 64
}

ENVIRONNEMENT="${1:-}"
case "$ENVIRONNEMENT" in beta | prod | dev) shift ;; *) usage ;; esac
[[ "$(id -u)" -eq 0 ]] || mourir "à lancer avec sudo" 77
exiger_commande jq

instantane=""
date_cible=""
chemins=()
en_place=0
lister=0
OUI=0
while [[ $# -gt 0 ]]; do
	case "$1" in
	--lister) lister=1 && shift ;;
	--instantane)
		[[ "${2:-}" =~ ^[0-9a-f]{8,64}$|^latest$ ]] || mourir "identifiant d'instantané invalide" 64
		instantane="$2" && shift 2
		;;
	--date) date_cible="${2:-}" && shift 2 ;;
	--chemin)
		c="${2:-}"
		[[ -n "$c" && "$c" != /* && "$c" != *..* ]] || mourir "chemin invalide (relatif, sans « .. ») : $c" 64
		chemins+=("$c") && shift 2
		;;
	--en-place) en_place=1 && shift ;;
	--oui) OUI=1 && shift ;;
	*) usage ;;
	esac
done

pilot() { "$ICI/../pilot.sh" "$ENVIRONNEMENT" "$@"; }
restic_c() { pilot --profile restauration run --rm --no-deps -T restauration restic "$@"; }

if ((lister)); then
	restic_c snapshots --tag pilot --tag "$ENVIRONNEMENT"
	exit 0
fi

# --- Choix de l'instantané ------------------------------------------------------------------
if [[ -n "$date_cible" ]]; then
	limite="$(date -d "$date_cible" +%s)" || mourir "date illisible : $date_cible" 64
	while IFS=' ' read -r horodatage id; do
		(($(date -d "$horodatage" +%s) <= limite)) && instantane="$id"
	done < <(restic_c snapshots --tag pilot --tag "$ENVIRONNEMENT" --json |
		jq -r 'sort_by(.time) | .[] | "\(.time) \(.short_id)"')
	[[ -n "$instantane" ]] || mourir "aucun instantané antérieur à $date_cible"
fi
instantane="${instantane:-latest}"
info "instantané retenu : $instantane"

# Chemins dans l'instantané : /donnees/fichiers/<relatif> ; « exports/… » -> /donnees/exports/…
inclusions=()
for c in "${chemins[@]}"; do
	if [[ "$c" == exports || "$c" == exports/* ]]; then
		inclusions+=(--include "/donnees/$c")
	else
		inclusions+=(--include "/donnees/fichiers/$c")
	fi
done

if ((en_place == 0)); then
	horodatage="$(date +%Y%m%d-%H%M%S)"
	cible="/restauration/fichiers-$horodatage"
	info "restauration sans écrasement vers $(sed -n 's/^PILOT_DIR_DONNEES=//p' "/etc/pilot/$ENVIRONNEMENT/pilot.env")/restauration/fichiers-$horodatage"
	restic_c restore "$instantane" --tag pilot --target "$cible" "${inclusions[@]}"
	info "terminé. Contrôler puis replacer les fichiers voulus dans le dossier des fichiers"
	info "(propriétaire 65532:65532) ; supprimer ensuite le dossier de restauration."
	exit 0
fi

# --- Restauration en place ---------------------------------------------------------------------
for c in "${chemins[@]}"; do
	[[ "$c" == exports || "$c" == exports/* ]] && mourir "les exports logiques se restaurent sans --en-place" 64
done
alerte "Restauration EN PLACE dans le volume des fichiers de « $ENVIRONNEMENT » (instantané $instantane)."
alerte "Les fichiers présents portant le même nom seront remplacés par leur version sauvegardée."
if ((OUI == 0)); then
	read -r -p "Taper « $ENVIRONNEMENT » pour confirmer : " r
	[[ "$r" == "$ENVIRONNEMENT" ]] || mourir "abandon" 1
fi
debut=$SECONDS
pilot stop api worker
# « instantané:sous-dossier » : le contenu de /donnees/fichiers est restauré à la racine du volume
if ((${#inclusions[@]} == 0)); then
	restic_c restore "$instantane:/donnees/fichiers" --tag pilot --target /donnees/fichiers
else
	restic_c restore "$instantane" --tag pilot --target / "${inclusions[@]}"
fi
pilot up -d --no-deps api worker
info "restauration en place terminée en $(duree_lisible $((SECONDS - debut)))"
