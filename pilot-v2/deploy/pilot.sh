#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — enveloppe « docker compose » par environnement
#
#   pilot.sh <dev|beta|prod> <arguments docker compose…>
#   ex. pilot.sh beta ps
#       pilot.sh beta logs -f --tail=200 api
#       pilot.sh prod --profile monitoring up -d
#
# Garanties :
#   - fichier d'environnement de CET environnement (/etc/pilot/<env>/pilot.env, ou
#     PILOT_FICHIER_ENV pour le dev) et contrôle que PILOT_ENV y correspond
#     (impossible de lancer la prod avec la configuration beta, et inversement) ;
#   - version active = cible du lien /opt/pilot/<env>/courant (sauf PILOT_VERSION
#     déjà exportée, utilisé par deployer.sh pendant une bascule) ;
#   - le dossier du projet compose est celui où se trouve ce script : appelé via
#     /opt/pilot/<env>/courant/pilot-v2/deploy/pilot.sh, les chemins montés restent
#     stables d'une version à l'autre.
# =============================================================================
set -euo pipefail

usage() {
	sed -n '3,9p' "$0" | sed 's/^# \{0,1\}//' >&2
	exit 64
}

ENVIRONNEMENT="${1:-}"
[[ $# -ge 2 ]] || usage
shift
case "$ENVIRONNEMENT" in
dev | beta | prod) ;;
*)
	echo "pilot.sh : environnement inconnu « $ENVIRONNEMENT » (dev|beta|prod)" >&2
	exit 64
	;;
esac

# Pas de résolution des liens symboliques : chemin stable via « courant »
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FICHIER_ENV="${PILOT_FICHIER_ENV:-/etc/pilot/$ENVIRONNEMENT/pilot.env}"

if [[ ! -r "$FICHIER_ENV" ]]; then
	echo "pilot.sh : fichier d'environnement illisible : $FICHIER_ENV (lancer avec sudo ?)" >&2
	exit 66
fi
if ! grep -qx "PILOT_ENV=$ENVIRONNEMENT" "$FICHIER_ENV"; then
	echo "pilot.sh : $FICHIER_ENV ne contient pas PILOT_ENV=$ENVIRONNEMENT — arrêt par sécurité" >&2
	exit 65
fi

if [[ -z "${PILOT_VERSION:-}" && -L "/opt/pilot/$ENVIRONNEMENT/courant" ]]; then
	PILOT_VERSION="$(basename "$(readlink -f "/opt/pilot/$ENVIRONNEMENT/courant")")"
fi
if [[ -n "${PILOT_VERSION:-}" ]]; then
	export PILOT_VERSION
fi

exec docker compose \
	--project-directory "$ICI" \
	-f "$ICI/docker-compose.yml" \
	--env-file "$FICHIER_ENV" \
	"$@"
