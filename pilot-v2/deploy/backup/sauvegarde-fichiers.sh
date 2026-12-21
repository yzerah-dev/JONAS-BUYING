#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — sauvegarde des fichiers (DAM/GED) et des exports logiques (restic)
#
# S'exécute : DANS le conteneur jetable « backup » (lecture seule sur les fichiers)
# Dépôt : RESTIC_REPOSITORY = bucket OVH Object Storage dans une AUTRE région que la
#         base, avec versionnage + verrouillage d'objets (Object Lock) : une suppression
#         par un attaquant ne crée qu'un marqueur, les versions verrouillées subsistent.
#
# Actions :
#   init         initialise le dépôt s'il n'existe pas (idempotent)
#   sauvegarde   instantané horaire de /donnees/fichiers et /donnees/exports
#   menage       application de la rétention + purge, puis contrôle de structure
#                (48 horaires, 35 quotidiens, 12 hebdomadaires, 12 mensuels)
#   verifier [N%] relecture d'un échantillon des données (défaut 5 %)
#   instantanes  liste des instantanés
#
# Codes de retour : 0 succès ; 3 = instantané créé mais fichiers illisibles (alerte) ;
# autre = échec.
# =============================================================================
set -euo pipefail
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=commun.sh
source "$ICI/commun.sh"

ACTION="${1:-}"
exiger_commande restic
exiger_variable RESTIC_REPOSITORY RESTIC_PASSWORD_FILE AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY PILOT_ENV

SOURCES=(/donnees/fichiers /donnees/exports)
ETIQUETTES=(--tag pilot --tag "$PILOT_ENV")
# Attente (au lieu d'un échec) si une autre opération tient le verrou du dépôt
ATTENTE=(--retry-lock 30m)

debut=$SECONDS
case "$ACTION" in
init)
	if restic cat config >/dev/null 2>&1; then
		info "dépôt restic déjà initialisé"
	else
		info "initialisation du dépôt restic"
		restic init
	fi
	;;
sauvegarde)
	for s in "${SOURCES[@]}"; do
		[[ -d "$s" ]] || mourir "source absente : $s"
	done
	# Supprime uniquement les verrous orphelins (processus disparus)
	restic unlock
	set +e
	restic backup "${ATTENTE[@]}" "${ETIQUETTES[@]}" --exclude-caches \
		--exclude '*.tmp' --exclude '*.part' --exclude '.~lock.*' \
		"${SOURCES[@]}"
	rc=$?
	set -e
	if ((rc == 3)); then
		alerte "instantané créé mais certains fichiers n'ont pas pu être lus (code 3)"
		exit 3
	fi
	((rc == 0)) || mourir "restic backup en échec (code $rc)" "$rc"
	restic snapshots "${ETIQUETTES[@]}" --latest 1 --compact
	;;
menage)
	restic unlock
	restic forget "${ATTENTE[@]}" "${ETIQUETTES[@]}" --group-by host,tags \
		--keep-hourly 48 --keep-daily 35 --keep-weekly 12 --keep-monthly 12 \
		--prune
	restic check "${ATTENTE[@]}"
	;;
verifier)
	sous_ensemble="${2:-5%}"
	info "relecture de $sous_ensemble des données du dépôt"
	restic check "${ATTENTE[@]}" --read-data-subset="$sous_ensemble"
	;;
instantanes)
	restic snapshots "${ETIQUETTES[@]}" --compact
	;;
*)
	mourir "usage : $(basename "$0") init|sauvegarde|menage|verifier [N%]|instantanes" 64
	;;
esac
info "action « $ACTION » terminée en $(duree_lisible $((SECONDS - debut)))"
