#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — restauration de la base PostgreSQL (côté HÔTE, en root)
#
#   restaurer-base.sh <env> [cible] [mode] [--oui]
#
# Cible (une seule ; défaut : la plus récente possible = fin des WAL archivés) :
#   --date "AAAA-MM-JJ HH:MM:SS+01"   restauration à un instant donné (fuseau OBLIGATOIRE)
#   --point NOM                      point de restauration nommé (ex. avant-2.1.0-20261220-101500,
#                                    créé automatiquement par deployer.sh avant chaque mise à jour)
#   --jeu LIBELLE                    une sauvegarde précise (libellé donné par « info »), sans rejeu
#                                    au-delà de sa fin cohérente
# Mode :
#   (défaut)   REMPLACEMENT de la base de l'environnement : arrêt api/worker, copie de sécurité
#              du volume actuel, restauration --delta, redémarrage, sauvegarde complète.
#   --cote     restauration dans une instance SÉPARÉE « postgres-cote » (production intacte) pour
#              examiner / extraire des données (suppression accidentelle).
#   --nettoyer-cote   arrête et supprime l'instance « côté » et son volume.
#   --sans-copie      (remplacement) ne pas copier le volume actuel avant restauration (disque plein).
#   --info            liste les sauvegardes disponibles et la plage de restauration.
#
# Procédures détaillées : docs/06-sauvegarde-restauration.md
# =============================================================================
set -euo pipefail
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PILOT_SCRIPT="restaurer-base"
# shellcheck source=commun.sh
source "$ICI/commun.sh"

usage() {
	sed -n '3,24p' "$0" | sed 's/^# \{0,1\}//' >&2
	exit 64
}

ENVIRONNEMENT="${1:-}"
case "$ENVIRONNEMENT" in beta | prod | dev) shift ;; *) usage ;; esac
[[ "$(id -u)" -eq 0 ]] || mourir "à lancer avec sudo" 77

cible_opts=()
cible_texte="dernière position disponible"
mode=remplacement
copie=1
OUI=0
while [[ $# -gt 0 ]]; do
	case "$1" in
	--date)
		[[ "${2:-}" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}\ [0-9]{2}:[0-9]{2}(:[0-9]{2})?[+-][0-9]{2}(:?[0-9]{2})?$ ]] ||
			mourir "date invalide « ${2:-} » : format AAAA-MM-JJ HH:MM:SS+01 (fuseau obligatoire)" 64
		cible_opts=(--type=time "--target=$2" --target-action=promote)
		cible_texte="instant $2"
		shift 2
		;;
	--point)
		[[ "${2:-}" =~ ^[A-Za-z0-9._-]+$ ]] || mourir "nom de point invalide" 64
		cible_opts=(--type=name "--target=$2" --target-action=promote)
		cible_texte="point nommé $2"
		shift 2
		;;
	--jeu)
		[[ "${2:-}" =~ ^[0-9]{8}-[0-9]{6}F(_[0-9]{8}-[0-9]{6}[DI])?$ ]] || mourir "libellé de sauvegarde invalide" 64
		cible_opts=(--type=immediate --target-action=promote "--set=$2")
		cible_texte="sauvegarde $2"
		shift 2
		;;
	--cote) mode=cote && shift ;;
	--nettoyer-cote) mode=nettoyer-cote && shift ;;
	--info) mode=info && shift ;;
	--sans-copie) copie=0 && shift ;;
	--oui) OUI=1 && shift ;;
	*) usage ;;
	esac
done

pilot() { "$ICI/../pilot.sh" "$ENVIRONNEMENT" "$@"; }
pgbr_restauration() { pilot --profile restauration run --rm --no-deps restauration gosu postgres pgbackrest --stanza=pilot "$@"; }

confirmer() {
	((OUI)) && return 0
	local r
	read -r -p "$1 Taper « $ENVIRONNEMENT » pour confirmer : " r
	[[ "$r" == "$ENVIRONNEMENT" ]] || mourir "abandon" 1
}

attendre_promotion() { # attendre_promotion <service> <socket>
	local service="$1" socket="$2" fin=$((SECONDS + 14400)) etat
	info "attente de la fin de la récupération ($service)…"
	until [[ "$(pilot exec -T "$service" psql -X -A -t -h "$socket" -U postgres -d postgres -c 'select pg_is_in_recovery()' 2>/dev/null || echo t)" == f ]]; do
		((SECONDS < fin)) || mourir "récupération non terminée après 4 h : voir « pilot.sh $ENVIRONNEMENT logs $service »"
		etat="$(pilot ps --format '{{.State}}' "$service" 2>/dev/null || true)"
		[[ "$etat" == running ]] || mourir "le service $service n'est plus en cours d'exécution ($etat) : voir ses journaux"
		sleep 5
	done
	info "récupération terminée : $service est ouvert en lecture-écriture"
}

nom_projet="pilot-$ENVIRONNEMENT"

case "$mode" in
info)
	pgbr_restauration info
	exit 0
	;;

nettoyer-cote)
	pilot --profile restauration rm -sf postgres-cote || true
	docker volume rm -f "${nom_projet}_pg_cote" >/dev/null 2>&1 || true
	info "instance « côté » supprimée"
	exit 0
	;;

cote)
	info "restauration « côté » ($cible_texte) : la production n'est pas modifiée"
	pilot --profile restauration rm -sf postgres-cote >/dev/null 2>&1 || true
	docker volume rm -f "${nom_projet}_pg_cote" >/dev/null 2>&1 || true
	debut=$SECONDS
	# Archivage désactivé : l'instance « côté » ne doit jamais écrire dans le dépôt
	pgbr_restauration --pg1-path=/var/lib/postgresql/cote --archive-mode=off "${cible_opts[@]}" restore
	pilot --profile restauration up -d --no-deps postgres-cote
	attendre_promotion postgres-cote /tmp
	info "instance « côté » prête en $(duree_lisible $((SECONDS - debut)))"
	cat <<EOF

  Consultation :   sudo $ICI/../pilot.sh $ENVIRONNEMENT exec postgres-cote psql -h /tmp -U postgres -d pilot
  Extraction d'une table (exemple) :
     sudo $ICI/../pilot.sh $ENVIRONNEMENT exec -T postgres-cote \\
        pg_dump -h /tmp -U postgres -d pilot --data-only --table=public.NOM_TABLE > extraction.sql
  Réinjection : à faire avec l'équipe applicative (contrôle des doublons et des liens).
  Nettoyage :      sudo $0 $ENVIRONNEMENT --nettoyer-cote

EOF
	exit 0
	;;
esac

# --- Mode remplacement ---------------------------------------------------------------------
alerte "REMPLACEMENT de la base « $ENVIRONNEMENT » par la $cible_texte."
alerte "Toutes les modifications postérieures à la cible seront PERDUES (sauf copie de sécurité)."
pgbr_restauration info
confirmer "Confirmer l'arrêt du service et la restauration ?"

debut=$SECONDS
horodatage="$(date +%Y%m%d-%H%M%S)"
info "arrêt de l'application (api, worker)"
pilot stop api worker
info "arrêt propre de PostgreSQL"
pilot stop postgres

if ((copie)); then
	image_pg="$(pilot config --format json | jq -r '.services.postgres.image')"
	vol_copie="${nom_projet}_pg_data_avant_restauration_$horodatage"
	info "copie de sécurité du volume actuel -> $vol_copie"
	docker volume create "$vol_copie" >/dev/null
	docker run --rm --network none --entrypoint /bin/bash \
		-v "${nom_projet}_pg_data:/source:ro" -v "$vol_copie:/copie" \
		"$image_pg" -c 'cp -a /source/. /copie/'
	info "copie conservée (à supprimer après validation : docker volume rm $vol_copie)"
fi

info "restauration pgBackRest (--delta) : $cible_texte"
pgbr_restauration --delta "${cible_opts[@]}" restore

info "redémarrage de PostgreSQL (rejeu des WAL jusqu'à la cible)"
pilot up -d --no-deps postgres
attendre_promotion postgres /var/run/postgresql

pilot exec -T postgres psql -X -h /var/run/postgresql -U postgres -d pilot -c \
	"select schemaname, relname, n_live_tup from pg_stat_user_tables order by n_live_tup desc limit 15;" || true

if ((OUI == 0)); then
	confirmer "Contrôler les données ci-dessus. Redémarrer l'application ?"
fi
pilot up -d --no-deps api worker
info "application redémarrée"

info "nouvelle sauvegarde complète (nouvelle ligne temporelle PostgreSQL)"
"$ICI/lancer-tache.sh" "$ENVIRONNEMENT" base-complete ||
	alerte "sauvegarde complète post-restauration en échec : la relancer au plus vite"

info "restauration terminée en $(duree_lisible $((SECONDS - debut)))"
