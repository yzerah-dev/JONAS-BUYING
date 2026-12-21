#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — sauvegarde physique de la base (pgBackRest -> OVH Object Storage)
#
# S'exécute : DANS le conteneur jetable « backup »
#   ./pilot.sh <env> --profile sauvegarde run --rm backup /opt/pilot/sauvegarde/sauvegarde-base.sh <action>
#   (en exploitation : via lancer-tache.sh, déclenché par les timers systemd)
#
# Actions :
#   init      création idempotente de la « stanza » pilot dans le dépôt + contrôle
#   complete  sauvegarde complète      (dimanche)
#   diff      sauvegarde différentielle (lundi -> samedi)
#   incr      sauvegarde incrémentale   (avant chaque mise à jour applicative)
#   verifier  vérification de l'intégrité de tout le dépôt (pgbackrest verify)
#   info      état du dépôt (sauvegardes disponibles, plage WAL)
#
# Après chaque sauvegarde : « pgbackrest check » force une bascule WAL et vérifie
# que l'archivage continu fonctionne (condition de la restauration à un instant donné).
# Code de retour : 0 succès, autre = échec (alerte Prometheus via lancer-tache.sh).
# =============================================================================
set -euo pipefail
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=commun.sh
source "$ICI/commun.sh"

ACTION="${1:-}"
STANZA=pilot

exiger_commande pgbackrest gosu
exiger_variable PGBACKREST_REPO1_S3_BUCKET PGBACKREST_REPO1_S3_ENDPOINT PGBACKREST_REPO1_S3_REGION \
	PGBACKREST_REPO1_S3_KEY PGBACKREST_REPO1_S3_KEY_SECRET PGBACKREST_REPO1_CIPHER_PASS

pgbr() { en_tant_que_postgres pgbackrest --stanza="$STANZA" "$@"; }

debut=$SECONDS
case "$ACTION" in
init)
	info "création / contrôle de la stanza $STANZA (dépôt ${PGBACKREST_REPO1_S3_BUCKET}${PGBACKREST_REPO1_PATH:-})"
	pgbr stanza-create
	pgbr check
	;;
complete | diff | incr)
	declare -A TYPES=([complete]=full [diff]=diff [incr]=incr)
	info "sauvegarde ${ACTION} (type pgBackRest ${TYPES[$ACTION]}) : début"
	pgbr --type="${TYPES[$ACTION]}" backup
	info "contrôle de l'archivage WAL"
	pgbr check
	pgbr info
	;;
verifier)
	info "vérification de l'intégrité du dépôt (lecture de toutes les sauvegardes et WAL)"
	# pgbackrest verify renvoie 0 même lorsqu'il détecte des fichiers corrompus (constaté en
	# 2.50) : le résultat est donc déterminé par l'analyse de sa sortie.
	sortie="$(mktemp)"
	pgbr verify 2>&1 | tee "$sortie"
	if grep -qE 'status: error|invalid result|missing: [1-9]|ERROR:' "$sortie"; then
		rm -f "$sortie"
		mourir "le dépôt pgBackRest présente des anomalies (voir ci-dessus)" 2
	fi
	rm -f "$sortie"
	info "dépôt pgBackRest intègre"
	;;
info)
	pgbr info
	;;
*)
	mourir "usage : $(basename "$0") init|complete|diff|incr|verifier|info" 64
	;;
esac
info "action « $ACTION » terminée en $(duree_lisible $((SECONDS - debut)))"
