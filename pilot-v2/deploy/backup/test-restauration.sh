#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — test de restauration automatisé (mensuel)
#
# S'exécute : DANS un conteneur jetable « backup » (supprimé à la fin : run --rm),
# déclenché par le timer systemd pilot-test-restauration@<env>.timer.
# La production n'est jamais modifiée : restauration dans /restauration-test (volume
# dédié), instance PostgreSQL temporaire sans réseau et SANS archivage WAL (la copie
# ne peut rien écrire dans le dépôt de sauvegarde).
#
# Étapes et critères de réussite :
#   1. restauration pgBackRest de la dernière sauvegarde + rejeu de tous les WAL archivés
#      -> durée mesurée (preuve de RTO base) ;
#   2. démarrage de l'instance, fin de la récupération ;
#   3. comptage EXACT des lignes de chaque table, comparé à la production :
#      même liste de tables ; aucune table vide si elle ne l'est pas en production ;
#      écart ≤ PILOT_TEST_TOLERANCE_PCT % (activité depuis la dernière archive) ;
#   4. âge de la dernière transaction restaurée (indicateur de RPO) ;
#   5. pgbackrest verify (intégrité de tout le dépôt base) ;
#   6. restic : relecture de 5 % des données + restauration d'un échantillon de
#      fichiers comparés octet par octet (SHA-256) aux fichiers en production.
# Résultats : /rapports/test-restauration-<date>.txt et métriques /metriques/test_restauration.prom
# Code de retour : 0 si tous les critères sont remplis.
# =============================================================================
set -euo pipefail
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=commun.sh
source "$ICI/commun.sh"

exiger_commande pgbackrest gosu pg_ctl psql restic jq sha256sum shuf
exiger_variable PILOT_ENV PGBACKREST_REPO1_S3_BUCKET PGBACKREST_REPO1_CIPHER_PASS

RACINE=/restauration-test
DONNEES="$RACINE/data"
SOCKET="$RACINE/sock"
PORT=5433
TOLERANCE="${PILOT_TEST_TOLERANCE_PCT:-2}"
ECHANTILLON="${PILOT_TEST_ECHANTILLON_FICHIERS:-20}"
SOUS_ENSEMBLE_RESTIC="${PILOT_TEST_SOUS_ENSEMBLE_RESTIC:-5%}"
HORODATAGE="$(date +%Y%m%d-%H%M%S)"
RAPPORT="/rapports/test-restauration-$PILOT_ENV-$HORODATAGE.txt"
METRIQUES=/metriques/test_restauration.prom

echecs=0
duree_base=0
ecart_donnees=-1
nb_tables=0
fichiers_ok=0
fichiers_compares=0

mkdir -p /rapports
exec > >(tee -a "$RAPPORT") 2>&1

echec() {
	erreur "CRITÈRE NON REMPLI : $*"
	echecs=$((echecs + 1))
}

psql_test() { en_tant_que_postgres psql -X -A -t -q -h "$SOCKET" -p "$PORT" -U postgres "$@"; }
psql_prod() { en_tant_que_postgres psql -X -A -t -q -h /var/run/postgresql -U postgres "$@"; }

arreter_instance() {
	if [[ -f "$DONNEES/postmaster.pid" ]]; then
		en_tant_que_postgres pg_ctl -D "$DONNEES" -m immediate stop >/dev/null 2>&1 || true
	fi
}

nettoyer() {
	local code=$?
	arreter_instance
	rm -rf "${DONNEES:?}" "$SOCKET" "$RACINE/spool" "$RACINE/fichiers" "$RACINE/pg_hba.conf" "$RACINE/journal" \
		"$RACINE/restaure.txt" "$RACINE/production.txt" "$RACINE/echantillon.txt"
	{
		echo "# HELP pilot_test_restauration_succes 1 si le dernier test de restauration a rempli tous les critères"
		echo "# TYPE pilot_test_restauration_succes gauge"
		echo "pilot_test_restauration_succes{env=\"$PILOT_ENV\"} $(((code == 0 && echecs == 0) ? 1 : 0))"
		echo "# HELP pilot_test_restauration_timestamp_seconds date du dernier test de restauration"
		echo "# TYPE pilot_test_restauration_timestamp_seconds gauge"
		echo "pilot_test_restauration_timestamp_seconds{env=\"$PILOT_ENV\"} $(date +%s)"
		echo "# HELP pilot_test_restauration_duree_base_secondes durée de restauration + récupération de la base"
		echo "# TYPE pilot_test_restauration_duree_base_secondes gauge"
		echo "pilot_test_restauration_duree_base_secondes{env=\"$PILOT_ENV\"} $duree_base"
		echo "# HELP pilot_test_restauration_ecart_donnees_secondes âge de la dernière transaction restaurée au moment du test"
		echo "# TYPE pilot_test_restauration_ecart_donnees_secondes gauge"
		echo "pilot_test_restauration_ecart_donnees_secondes{env=\"$PILOT_ENV\"} $ecart_donnees"
		echo "# HELP pilot_test_restauration_tables nombre de tables comparées"
		echo "# TYPE pilot_test_restauration_tables gauge"
		echo "pilot_test_restauration_tables{env=\"$PILOT_ENV\"} $nb_tables"
		echo "# HELP pilot_test_restauration_fichiers_identiques fichiers restaurés identiques à la production"
		echo "# TYPE pilot_test_restauration_fichiers_identiques gauge"
		echo "pilot_test_restauration_fichiers_identiques{env=\"$PILOT_ENV\"} $fichiers_ok"
	} | ecrire_metrique "$METRIQUES" || true
	if ((code == 0 && echecs == 0)); then
		info "TEST DE RESTAURATION RÉUSSI — rapport : $RAPPORT"
	else
		erreur "TEST DE RESTAURATION EN ÉCHEC ($echecs critère(s), code $code) — rapport : $RAPPORT"
	fi
}
trap nettoyer EXIT

# Comptage exact de toutes les tables utilisateur (une requête, identifiants protégés)
SQL_COMPTAGE="select format('%s.%s', table_schema, table_name) || '|' ||
  (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', table_schema, table_name), false, true, '')))[1]::text
  from information_schema.tables
  where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
  order by 1;"

info "=== Test de restauration — environnement $PILOT_ENV — $(date '+%d/%m/%Y %H:%M') ==="

# --- 1. Restauration de la base -------------------------------------------------------
arreter_instance
rm -rf "${DONNEES:?}" "$SOCKET" "$RACINE/spool" "$RACINE/journal"
install -d -o postgres -g postgres -m 0700 "$DONNEES" "$SOCKET" "$RACINE/spool" "$RACINE/journal"
en_tant_que_postgres pgbackrest --stanza=pilot info

debut=$SECONDS
info "1/6 restauration pgBackRest dans $DONNEES (archivage désactivé sur la copie)"
en_tant_que_postgres env PGBACKREST_SPOOL_PATH="$RACINE/spool" \
	pgbackrest --stanza=pilot --pg1-path="$DONNEES" --archive-mode=off restore

# NB : max_connections & co. ne doivent pas être inférieurs à ceux de la production
# (sinon PostgreSQL refuse de rejouer les WAL) : seuls des réglages neutres sont modifiés.
printf 'local all postgres peer\n' >"$RACINE/pg_hba.conf"
chown postgres:postgres "$RACINE/pg_hba.conf"

info "2/6 démarrage de l'instance temporaire et rejeu des WAL"
en_tant_que_postgres env PGBACKREST_SPOOL_PATH="$RACINE/spool" \
	pg_ctl -D "$DONNEES" -l "$RACINE/journal/postgresql.log" -w -t 14400 \
	-o "-c config_file=$DONNEES/postgresql.conf -c hba_file=$RACINE/pg_hba.conf -c listen_addresses='' -c port=$PORT -c unix_socket_directories=$SOCKET -c archive_mode=off -c shared_buffers=256MB -c shared_preload_libraries=''" \
	start

fin_attente=$((SECONDS + 14400))
until [[ "$(psql_test -d postgres -c 'select pg_is_in_recovery()' 2>/dev/null || echo t)" == f ]]; do
	((SECONDS < fin_attente)) || mourir "la récupération ne s'est pas terminée en 4 h"
	sleep 5
done
duree_base=$((SECONDS - debut))
info "base restaurée et ouverte en $(duree_lisible "$duree_base") (objectif RTO global ≤ 4 h)"

# --- 3. Comparaison des comptages ----------------------------------------------------
info "3/6 comparaison du nombre d'enregistrements par table (tolérance $TOLERANCE %)"
psql_test -d pilot -c "$SQL_COMPTAGE" >"$RACINE/restaure.txt"
psql_prod -d pilot -c "$SQL_COMPTAGE" >"$RACINE/production.txt"
nb_tables=$(wc -l <"$RACINE/restaure.txt")
nb_tables_prod=$(wc -l <"$RACINE/production.txt")
((nb_tables > 0)) || echec "aucune table restaurée"
((nb_tables == nb_tables_prod)) || echec "nombre de tables différent (restauré $nb_tables / production $nb_tables_prod)"

total_restaure=0
printf '%-55s %12s %12s\n' "TABLE" "RESTAURÉ" "PRODUCTION"
while IFS='|' read -r table n_prod; do
	n_rest="$(awk -F'|' -v t="$table" '$1 == t { print $2 }' "$RACINE/restaure.txt")"
	printf '%-55s %12s %12s\n' "$table" "${n_rest:-ABSENTE}" "$n_prod"
	if [[ -z "$n_rest" ]]; then
		echec "table absente de la copie : $table"
		continue
	fi
	total_restaure=$((total_restaure + n_rest))
	if ((n_prod > 0 && n_rest == 0)); then
		echec "table vide dans la copie mais pas en production : $table"
	elif ((n_prod > 0)) && (((n_prod - n_rest) * 100 > n_prod * TOLERANCE)); then
		echec "écart supérieur à $TOLERANCE % sur $table ($n_rest / $n_prod)"
	fi
done <"$RACINE/production.txt"
((total_restaure > 0)) || echec "la copie restaurée ne contient aucun enregistrement"
info "total des enregistrements restaurés : $total_restaure"

# --- 4. Fraîcheur des données -----------------------------------------------------------
ecart_donnees="$(psql_test -d postgres -c "select coalesce(extract(epoch from now() - pg_last_xact_replay_timestamp())::bigint, -1)")"
info "4/6 dernière transaction restaurée il y a ${ecart_donnees} s (dépend aussi de l'activité au moment du test)"
arreter_instance

# --- 5. Intégrité du dépôt base -------------------------------------------------------------
if [[ "${PILOT_TEST_VERIFY:-1}" == 1 ]]; then
	info "5/6 pgbackrest verify (intégrité de toutes les sauvegardes et archives)"
	"$ICI/sauvegarde-base.sh" verifier || echec "pgbackrest verify a détecté une anomalie"
else
	info "5/6 pgbackrest verify ignoré (PILOT_TEST_VERIFY=0)"
fi

# --- 6. Fichiers (restic) -----------------------------------------------------------------
if [[ -n "${RESTIC_REPOSITORY:-}" && "$RESTIC_REPOSITORY" != non-configure ]]; then
	info "6/6 restic : relecture de $SOUS_ENSEMBLE_RESTIC du dépôt"
	restic check --retry-lock 30m --read-data-subset="$SOUS_ENSEMBLE_RESTIC" || echec "restic check a détecté une anomalie"

	instantane="$(restic snapshots --tag pilot --tag "$PILOT_ENV" --latest 1 --json | jq -r '.[-1].short_id // empty')"
	if [[ -z "$instantane" ]]; then
		echec "aucun instantané restic"
	else
		date_inst="$(restic snapshots --json "$instantane" | jq -r '.[0].time')"
		info "échantillon de $ECHANTILLON fichiers de l'instantané $instantane ($date_inst)"
		restic ls --json --recursive "$instantane" /donnees/fichiers |
			jq -r 'select(.struct_type == "node" and .type == "file") | .path' |
			shuf -n "$ECHANTILLON" >"$RACINE/echantillon.txt" || true
		if [[ -s "$RACINE/echantillon.txt" ]]; then
			inclusions=()
			while IFS= read -r chemin; do inclusions+=(--include "$chemin"); done <"$RACINE/echantillon.txt"
			mkdir -p "$RACINE/fichiers"
			restic restore "$instantane" --target "$RACINE/fichiers" "${inclusions[@]}"
			limite="$(date -d "$date_inst" +%s)"
			while IFS= read -r chemin; do
				# Fichier modifié en production depuis l'instantané : comparaison non significative
				if [[ ! -f "$chemin" ]] || (($(stat -c %Y "$chemin") > limite)); then
					continue
				fi
				fichiers_compares=$((fichiers_compares + 1))
				if [[ "$(sha256sum <"$chemin")" == "$(sha256sum <"$RACINE/fichiers$chemin")" ]]; then
					fichiers_ok=$((fichiers_ok + 1))
				else
					echec "fichier restauré différent de la production : $chemin"
				fi
			done <"$RACINE/echantillon.txt"
			info "fichiers identiques : $fichiers_ok / $fichiers_compares comparés"
		elif [[ -n "$(find /donnees/fichiers -type f -print -quit)" ]]; then
			echec "aucun fichier dans l'instantané alors que la production en contient"
		else
			alerte "aucun fichier en production ni dans l'instantané (environnement vide)"
		fi
	fi
else
	alerte "6/6 restic non configuré : fichiers non testés"
	echec "dépôt restic non configuré"
fi

((echecs == 0)) || exit 1
