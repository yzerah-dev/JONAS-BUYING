#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — point d'entrée de l'image jonas-pilot-postgres
#
# 1. Charge les secrets Docker (/run/secrets/*) dans les variables attendues par
#    pgBackRest et restic. Ces outils n'acceptent pas leurs clés en argument de
#    ligne de commande (bonne pratique) : fichier de config ou environnement.
#    Seuls les secrets montés dans CE service sont chargés (cf. docker-compose.yml).
# 2. Lance PostgreSQL (docker-entrypoint.sh officiel) ou la commande demandée.
# =============================================================================
set -euo pipefail

charger_secret() {
	local fichier="/run/secrets/$1" variable="$2"
	if [[ -r "$fichier" && -s "$fichier" ]]; then
		export "$variable"="$(tr -d '\r\n' <"$fichier")"
	fi
}

charger_secret pgbackrest_s3_key        PGBACKREST_REPO1_S3_KEY
charger_secret pgbackrest_s3_key_secret PGBACKREST_REPO1_S3_KEY_SECRET
charger_secret pgbackrest_cipher_pass   PGBACKREST_REPO1_CIPHER_PASS
charger_secret restic_s3_key            AWS_ACCESS_KEY_ID
charger_secret restic_s3_key_secret     AWS_SECRET_ACCESS_KEY
if [[ -r /run/secrets/restic_password && -s /run/secrets/restic_password ]]; then
	export RESTIC_PASSWORD_FILE=/run/secrets/restic_password
fi

# Serveur PostgreSQL : on délègue au point d'entrée officiel (initdb, scripts d'init…)
if [[ "${1:-}" == "postgres" || "${1:-}" == -* ]]; then
	exec docker-entrypoint.sh "$@"
fi

if [[ $# -eq 0 ]]; then
	echo "Image jonas-pilot-postgres : préciser une commande (ex. /opt/pilot/sauvegarde/sauvegarde-base.sh info)" >&2
	exit 64
fi
exec "$@"
