#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — état de l'archivage continu des WAL (côté HÔTE, toutes les 5 min)
#
#   etat-wal.sh <env>
#
# Lit pg_stat_archiver et la taille de pg_wal dans le conteneur postgres et publie :
#   pilot_wal_dernier_archivage_timestamp_seconds   dernier segment archivé avec succès
#   pilot_wal_dernier_echec_timestamp_seconds        dernier échec d'archivage
#   pilot_wal_echecs_total / pilot_wal_archives_total
#   pilot_wal_taille_octets                          volume de pg_wal (gonfle si l'archivage bloque)
# Alerte (cf. monitoring/regles) : échec plus récent que le dernier succès, ou pg_wal > seuil.
# =============================================================================
set -euo pipefail
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PILOT_SCRIPT="etat-wal"
# shellcheck source=commun.sh
source "$ICI/commun.sh"

ENVIRONNEMENT="${1:-}"
case "$ENVIRONNEMENT" in beta | prod | dev) ;; *) mourir "usage : etat-wal.sh <env>" 64 ;; esac
FICHIER_ENV="${PILOT_FICHIER_ENV:-/etc/pilot/$ENVIRONNEMENT/pilot.env}"
DONNEES="$(sed -n 's/^PILOT_DIR_DONNEES=//p' "$FICHIER_ENV" | tail -n 1)"
mkdir -p "$DONNEES/metriques"

SQL="select coalesce(extract(epoch from last_archived_time), 0)::bigint,
            coalesce(extract(epoch from last_failed_time), 0)::bigint,
            failed_count, archived_count,
            (select coalesce(sum(size), 0) from pg_ls_waldir())
     from pg_stat_archiver"

ligne="$("$ICI/../pilot.sh" "$ENVIRONNEMENT" exec -T postgres \
	psql -X -A -t -F ' ' -h /var/run/postgresql -U postgres -d postgres -c "$SQL")"
read -r dernier_ok dernier_echec echecs archives taille <<<"$ligne"
[[ "$taille" =~ ^[0-9]+$ ]] || mourir "réponse inattendue de PostgreSQL : $ligne"

e="env=\"$ENVIRONNEMENT\""
ecrire_metrique "$DONNEES/metriques/wal.prom" <<EOF
# HELP pilot_wal_dernier_archivage_timestamp_seconds Dernier segment WAL archivé avec succès
# TYPE pilot_wal_dernier_archivage_timestamp_seconds gauge
pilot_wal_dernier_archivage_timestamp_seconds{$e} $dernier_ok
# HELP pilot_wal_dernier_echec_timestamp_seconds Dernier échec d'archivage WAL
# TYPE pilot_wal_dernier_echec_timestamp_seconds gauge
pilot_wal_dernier_echec_timestamp_seconds{$e} $dernier_echec
# HELP pilot_wal_echecs_total Échecs d'archivage depuis la dernière remise à zéro des statistiques
# TYPE pilot_wal_echecs_total counter
pilot_wal_echecs_total{$e} $echecs
# HELP pilot_wal_archives_total Segments archivés depuis la dernière remise à zéro des statistiques
# TYPE pilot_wal_archives_total counter
pilot_wal_archives_total{$e} $archives
# HELP pilot_wal_taille_octets Taille du répertoire pg_wal
# TYPE pilot_wal_taille_octets gauge
pilot_wal_taille_octets{$e} $taille
EOF
info "WAL : dernier archivage $(date -d "@$dernier_ok" '+%F %T' 2>/dev/null || echo jamais), échecs $echecs, pg_wal $(numfmt --to=iec "$taille")"
