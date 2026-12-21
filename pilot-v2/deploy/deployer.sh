#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — préparation, publication et retour arrière d'une version
#
#   deployer.sh preparer <env> <version> [--depot DIR] [--ref REF] [--sans-construction] [--ignorer-trivy]
#       Extrait la référence git (défaut : tag v<version>) dans /opt/pilot/<env>/releases/<version>,
#       construit les images (API, et PostgreSQL / Caddy si leur étiquette n'existe pas encore),
#       analyse l'image API avec Trivy si présent, extrait le front vers /srv/pilot/<env>/versions/<version>.
#       --sans-construction : l'image API a été importée (importer-image), cas de la prod.
#
#   deployer.sh publier <env> <version> [--oui] [--sans-sauvegarde]
#       Point de restauration nommé « avant-<version>-<date> » + sauvegarde incrémentale,
#       migrations, bascule, contrôle de santé, bascule du front, test de fumée.
#       Retour automatique à la version précédente si l'API ne devient pas saine.
#
#   deployer.sh retour <env> <version> [--oui]
#       Revient à une version déjà préparée (sans migration ; voir docs/05-deploiement.md
#       si le schéma de base a changé entre-temps).
#
#   deployer.sh etat <env>
#   deployer.sh exporter-image <env> <version> <fichier.tar.zst>    (beta -> prod)
#   deployer.sh importer-image <fichier.tar.zst>
#
# À lancer en root (sudo). Chaque opération est tracée dans /var/log/pilot/<env>/deploiements.log.
# =============================================================================
set -euo pipefail

ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PILOT_SCRIPT="deployer"
# shellcheck source=backup/commun.sh
source "$ICI/backup/commun.sh"

usage() {
	sed -n '3,25p' "$0" | sed 's/^# \{0,1\}//' >&2
	exit 64
}

verifier_env() {
	case "${1:-}" in
	dev | beta | prod) ;;
	*) mourir "environnement inconnu « ${1:-} » (dev|beta|prod)" 64 ;;
	esac
}

verifier_version() {
	[[ "${1:-}" =~ ^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$ ]] || mourir "version invalide : « ${1:-} »" 64
}

# Lecture d'une valeur du fichier d'environnement SANS l'exécuter (valeurs avec espaces)
lire_conf() {
	local cle="$1" fichier="${PILOT_FICHIER_ENV:-/etc/pilot/$ENVIRONNEMENT/pilot.env}"
	[[ -r "$fichier" ]] || mourir "fichier d'environnement illisible : $fichier" 66
	sed -n "s/^${cle}=//p" "$fichier" | tail -n 1
}

confirmer() {
	[[ "${OUI:-0}" == 1 ]] && return 0
	local reponse
	read -r -p "$1 Taper « $ENVIRONNEMENT » pour confirmer : " reponse
	[[ "$reponse" == "$ENVIRONNEMENT" ]] || mourir "abandon (confirmation non donnée)" 1
}

tracer() {
	local dossier
	dossier="$(lire_conf PILOT_DIR_JOURNAUX)"
	mkdir -p "$dossier"
	printf '%s %s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "${SUDO_USER:-$(id -un)}" "$*" >>"$dossier/deploiements.log"
	info "$*"
}

compose() {
	PILOT_VERSION="$VERSION_CIBLE" "$BASE/courant/pilot-v2/deploy/pilot.sh" "$ENVIRONNEMENT" "$@"
}

image_existe() { docker image inspect "$1" >/dev/null 2>&1; }

basculer_lien() { # basculer_lien <lien> <cible relative> : remplacement atomique
	local lien="$1" cible="$2"
	ln -sfn "$cible" "$lien.nouveau"
	mv -Tf "$lien.nouveau" "$lien"
}

attendre_sante() { # attendre_sante <service> <délai s>
	local service="$1" delai="$2" id etat=""
	local fin=$((SECONDS + delai))
	while ((SECONDS < fin)); do
		id="$(compose ps -q "$service" 2>/dev/null | head -n 1)"
		if [[ -n "$id" ]]; then
			etat="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || true)"
			[[ "$etat" == healthy ]] && return 0
		fi
		sleep 3
	done
	erreur "le service $service n'est pas sain après ${delai}s (état : ${etat:-absent})"
	return 1
}

verifier_secrets() {
	local dossier gid f mode groupe manquants=0
	dossier="$(lire_conf PILOT_SECRETS_DIR)"
	gid="$(lire_conf PILOT_GID_SECRETS)"
	for f in pg_superuser_password pg_app_password pg_supervision_password session_secret \
		google_client_secret anthropic_api_key pgbackrest_s3_key pgbackrest_s3_key_secret \
		pgbackrest_cipher_pass restic_password restic_s3_key restic_s3_key_secret grafana_admin_password; do
		if [[ ! -f "$dossier/$f" ]]; then
			erreur "secret absent : $dossier/$f"
			manquants=$((manquants + 1))
			continue
		fi
		mode="$(stat -c '%a' "$dossier/$f")"
		groupe="$(stat -c '%g' "$dossier/$f")"
		if [[ "${mode: -1}" != 0 || "$groupe" != "$gid" ]]; then
			erreur "droits incorrects sur $dossier/$f (attendu root:$gid 0440, trouvé $mode gid=$groupe)"
			manquants=$((manquants + 1))
		fi
	done
	((manquants == 0)) || mourir "$manquants secret(s) absent(s) ou mal protégé(s)" 78
}

extraire_web() { # extraire_web <version>
	local version="$1" web cid
	web="$(lire_conf PILOT_DIR_WEB)"
	if [[ -f "$web/versions/$version/index.html" ]]; then
		info "front $version déjà extrait"
		return 0
	fi
	mkdir -p "$web/versions"
	rm -rf "$web/versions/$version.tmp"
	mkdir -p "$web/versions/$version.tmp"
	cid="$(docker create "jonas-pilot-api:$version")"
	docker cp "$cid:/app/web/." "$web/versions/$version.tmp/"
	docker rm "$cid" >/dev/null
	[[ -f "$web/versions/$version.tmp/index.html" ]] || mourir "index.html absent de l'image $version"
	chmod -R u=rwX,go=rX "$web/versions/$version.tmp"
	mv -T "$web/versions/$version.tmp" "$web/versions/$version"
	info "front $version extrait vers $web/versions/$version"
}

# Services à recréer si leur configuration montée a changé entre deux versions
services_config_modifiee() { # <ancienne release> <nouvelle release>
	local a="$1/pilot-v2/deploy" n="$2/pilot-v2/deploy" liste=()
	[[ -d "$a" ]] || return 0
	diff -rq "$a/postgres" "$n/postgres" >/dev/null 2>&1 &&
		diff -q "$a/backup/pgbackrest.conf" "$n/backup/pgbackrest.conf" >/dev/null 2>&1 || liste+=(postgres)
	diff -rq "$a/caddy" "$n/caddy" >/dev/null 2>&1 || liste+=(caddy)
	if [[ -n "$(compose ps -q prometheus 2>/dev/null)" ]]; then
		diff -rq "$a/monitoring" "$n/monitoring" >/dev/null 2>&1 || liste+=(prometheus grafana blackbox)
	fi
	echo "${liste[*]:-}"
}

test_fumee() {
	local domaine ip code
	domaine="$(lire_conf PILOT_DOMAINE)"
	ip="$(lire_conf PILOT_IP_PUBLIQUE)"
	ip="${ip:-127.0.0.1}"
	local options=(-sS -o /dev/null -w '%{http_code}' --max-time 15 --resolve "$domaine:443:$ip")
	[[ "$ENVIRONNEMENT" == dev ]] && options+=(-k)
	code="$(curl "${options[@]}" "https://$domaine/api/health" || echo 000)"
	case "$code" in
	200) info "test de fumée : /api/health = 200" ;;
	403) alerte "test de fumée : 403 (filtrage PILOT_IPS_AUTORISEES) — vérifier depuis un poste autorisé" ;;
	*) erreur "test de fumée : /api/health = $code" && return 1 ;;
	esac
	code="$(curl "${options[@]}" "https://$domaine/" || echo 000)"
	[[ "$code" == 200 || "$code" == 403 ]] || { erreur "test de fumée : / = $code" && return 1; }
}

# ------------------------------------------------------------------------------------

cmd_preparer() {
	local depot="$BASE/depot" ref="" construire=1 ignorer_trivy=0
	while [[ $# -gt 0 ]]; do
		case "$1" in
		--depot) depot="$2" && shift 2 ;;
		--ref) ref="$2" && shift 2 ;;
		--sans-construction) construire=0 && shift ;;
		--ignorer-trivy) ignorer_trivy=1 && shift ;;
		*) usage ;;
		esac
	done
	ref="${ref:-v$VERSION_CIBLE}"
	local dest="$BASE/releases/$VERSION_CIBLE"
	mkdir -p "$BASE/releases"

	if [[ -d "$dest" ]]; then
		info "release $VERSION_CIBLE déjà extraite ($dest)"
	else
		exiger_commande git tar
		[[ -d "$depot/.git" ]] || mourir "dépôt git introuvable : $depot" 66
		if git -C "$depot" remote get-url origin >/dev/null 2>&1; then
			git -C "$depot" fetch --tags --prune origin
		fi
		git -C "$depot" rev-parse --verify "$ref^{commit}" >/dev/null || mourir "référence git inconnue : $ref"
		rm -rf "$dest.tmp"
		mkdir -p "$dest.tmp"
		git -C "$depot" archive --format=tar "$ref" pilot-v2 | tar -x -C "$dest.tmp"
		git -C "$depot" rev-parse "$ref^{commit}" >"$dest.tmp/COMMIT"
		echo "$ref" >"$dest.tmp/REF"
		mv -T "$dest.tmp" "$dest"
		tracer "preparer $VERSION_CIBLE : $ref ($(cat "$dest/COMMIT")) extrait"
	fi

	local pg_tag caddy_tag
	pg_tag="$(lire_conf PILOT_IMAGE_PG_TAG)"
	caddy_tag="$(lire_conf PILOT_IMAGE_CADDY_TAG)"
	local pilot_rel="$dest/pilot-v2/deploy/pilot.sh"
	if ((construire)); then
		PILOT_VERSION="$VERSION_CIBLE" "$pilot_rel" "$ENVIRONNEMENT" build api
		image_existe "jonas-pilot-postgres:$pg_tag" || PILOT_VERSION="$VERSION_CIBLE" "$pilot_rel" "$ENVIRONNEMENT" build postgres
		image_existe "jonas-pilot-caddy:$caddy_tag" || PILOT_VERSION="$VERSION_CIBLE" "$pilot_rel" "$ENVIRONNEMENT" build caddy
	fi
	local img
	for img in "jonas-pilot-api:$VERSION_CIBLE" "jonas-pilot-postgres:$pg_tag" "jonas-pilot-caddy:$caddy_tag"; do
		image_existe "$img" || mourir "image absente : $img (construire ou importer-image)"
	done

	if command -v trivy >/dev/null 2>&1; then
		info "analyse Trivy de jonas-pilot-api:$VERSION_CIBLE (vulnérabilités HIGH/CRITICAL corrigeables)"
		if ! trivy image --quiet --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 "jonas-pilot-api:$VERSION_CIBLE"; then
			((ignorer_trivy)) || mourir "Trivy a trouvé des vulnérabilités corrigeables : corriger ou relancer avec --ignorer-trivy (décision tracée)"
			tracer "preparer $VERSION_CIBLE : vulnérabilités Trivy IGNORÉES sur décision de ${SUDO_USER:-$(id -un)}"
		fi
	else
		alerte "Trivy absent : image non analysée (cf. docs/07-securite-exploitation.md)"
	fi

	extraire_web "$VERSION_CIBLE"
	tracer "preparer $VERSION_CIBLE : prêt (publier avec : deployer.sh publier $ENVIRONNEMENT $VERSION_CIBLE)"
}

basculer_vers() { # basculer_vers <version> <avec_migrations 0|1>
	local version="$1" migrer="$2" ancienne_rel="$3"
	local nouvelle_rel="$BASE/releases/$version" a_recreer web

	basculer_lien "$BASE/courant" "releases/$version"
	VERSION_CIBLE="$version"

	if ((migrer)); then
		if docker run --rm --network none --entrypoint /nodejs/bin/node "jonas-pilot-api:$version" \
			-e "process.exit(require('fs').existsSync('/app/dist-api/migrate.mjs')?0:3)"; then
			info "migrations de schéma…"
			compose --profile outils run --rm migration || return 1
		else
			alerte "pas de dist-api/migrate.mjs dans l'image : l'API applique ses migrations au démarrage"
		fi
	fi

	a_recreer="$(services_config_modifiee "$ancienne_rel" "$nouvelle_rel")"
	compose up -d --no-build || return 1
	if [[ -n "$a_recreer" ]]; then
		info "configuration modifiée, recréation : $a_recreer"
		# shellcheck disable=SC2086
		compose up -d --no-build --force-recreate $a_recreer || return 1
	fi
	attendre_sante postgres 180 || return 1
	attendre_sante api 180 || return 1

	web="$(lire_conf PILOT_DIR_WEB)"
	[[ -f "$web/versions/$version/index.html" ]] || extraire_web "$version"
	basculer_lien "$web/web" "versions/$version"
	test_fumee || return 1
}

cmd_publier() {
	local sauvegarde=1
	while [[ $# -gt 0 ]]; do
		case "$1" in
		--oui) OUI=1 && shift ;;
		--sans-sauvegarde) sauvegarde=0 && shift ;;
		*) usage ;;
		esac
	done
	[[ -d "$BASE/releases/$VERSION_CIBLE" ]] || mourir "release non préparée : $VERSION_CIBLE (deployer.sh preparer)"
	image_existe "jonas-pilot-api:$VERSION_CIBLE" || mourir "image jonas-pilot-api:$VERSION_CIBLE absente"
	verifier_secrets

	local ancienne="" ancienne_rel=""
	if [[ -L "$BASE/courant" ]]; then
		ancienne_rel="$(readlink -f "$BASE/courant")"
		ancienne="$(basename "$ancienne_rel")"
	fi
	[[ "$ancienne" == "$VERSION_CIBLE" ]] && alerte "la version $VERSION_CIBLE est déjà active : redéploiement"
	confirmer "Publier $VERSION_CIBLE sur $ENVIRONNEMENT (actuelle : ${ancienne:-aucune}) ?"
	tracer "publier $VERSION_CIBLE : début (précédente : ${ancienne:-aucune})"

	# Point de restauration nommé : permet une restauration exacte « juste avant la mise à jour »
	if [[ -n "$ancienne" && -n "$(VERSION_CIBLE="$ancienne" compose ps -q postgres 2>/dev/null)" ]]; then
		local point
		point="avant-$VERSION_CIBLE-$(date +%Y%m%d-%H%M%S)"
		VERSION_CIBLE="$ancienne" compose exec -T postgres psql -v ON_ERROR_STOP=1 -X -q -U postgres -d postgres \
			-c "select pg_create_restore_point('$point');" -c "select pg_switch_wal();" >/dev/null
		tracer "publier $VERSION_CIBLE : point de restauration « $point » créé"
		if ((sauvegarde)) && [[ "$ENVIRONNEMENT" != dev ]]; then
			"$ICI/backup/lancer-tache.sh" "$ENVIRONNEMENT" base-incr || mourir "sauvegarde préalable en échec : publication annulée"
		fi
	fi

	if basculer_vers "$VERSION_CIBLE" 1 "$ancienne_rel"; then
		tracer "publier $VERSION_CIBLE : RÉUSSI"
		return 0
	fi

	erreur "publication de $VERSION_CIBLE en échec"
	if [[ -n "$ancienne" ]]; then
		tracer "publier $VERSION_CIBLE : ÉCHEC -> retour automatique à $ancienne (sans annulation des migrations)"
		basculer_vers "$ancienne" 0 "$BASE/releases/$VERSION_CIBLE" || mourir "RETOUR AUTOMATIQUE EN ÉCHEC : intervention manuelle requise"
		tracer "retour automatique à $ancienne : réussi"
	fi
	exit 1
}

cmd_retour() {
	while [[ $# -gt 0 ]]; do
		case "$1" in
		--oui) OUI=1 && shift ;;
		*) usage ;;
		esac
	done
	[[ -d "$BASE/releases/$VERSION_CIBLE" ]] || mourir "release inconnue : $VERSION_CIBLE"
	image_existe "jonas-pilot-api:$VERSION_CIBLE" || mourir "image jonas-pilot-api:$VERSION_CIBLE absente"
	local actuelle_rel actuelle
	actuelle_rel="$(readlink -f "$BASE/courant" 2>/dev/null || true)"
	actuelle="$(basename "${actuelle_rel:-aucune}")"
	alerte "Retour arrière SANS migration inverse : si la version $actuelle a modifié le schéma de façon"
	alerte "incompatible, suivre la procédure de restauration au point « avant-$actuelle-… » (docs/06)."
	confirmer "Revenir de $actuelle à $VERSION_CIBLE sur $ENVIRONNEMENT ?"
	tracer "retour vers $VERSION_CIBLE : début (depuis $actuelle)"
	basculer_vers "$VERSION_CIBLE" 0 "$actuelle_rel" || mourir "retour vers $VERSION_CIBLE en échec"
	tracer "retour vers $VERSION_CIBLE : RÉUSSI"
}

cmd_etat() {
	local courant="(aucune)" r
	[[ -L "$BASE/courant" ]] && courant="$(basename "$(readlink -f "$BASE/courant")")"
	VERSION_CIBLE="$courant"
	echo "Environnement : $ENVIRONNEMENT    version active : $courant"
	echo "Versions préparées :"
	for r in "$BASE"/releases/*/; do
		[[ -d "$r" ]] || continue
		printf '  %-24s %s %s\n' "$(basename "$r")" "$(cat "$r/REF" 2>/dev/null || echo '?')" "$(cut -c1-12 "$r/COMMIT" 2>/dev/null || echo '')"
	done
	echo "Conteneurs :"
	compose ps --format 'table {{.Service}}\t{{.Status}}\t{{.Image}}' || true
	local metriques
	metriques="$(lire_conf PILOT_DIR_DONNEES)/metriques"
	if compgen -G "$metriques/tache_*.prom" >/dev/null; then
		echo "Dernières tâches (code retour) :"
		grep -h '^pilot_tache_dernier_code_retour' "$metriques"/tache_*.prom | sed 's/^pilot_tache_dernier_code_retour/  /'
	fi
}

cmd_exporter_image() {
	local fichier="${1:-}"
	[[ -n "$fichier" ]] || usage
	exiger_commande zstd sha256sum
	local pg_tag caddy_tag
	pg_tag="$(lire_conf PILOT_IMAGE_PG_TAG)"
	caddy_tag="$(lire_conf PILOT_IMAGE_CADDY_TAG)"
	docker save "jonas-pilot-api:$VERSION_CIBLE" "jonas-pilot-postgres:$pg_tag" "jonas-pilot-caddy:$caddy_tag" |
		zstd -T0 -10 -q -o "$fichier"
	sha256sum "$fichier" >"$fichier.sha256"
	tracer "exporter-image $VERSION_CIBLE -> $fichier ($(cut -d' ' -f1 "$fichier.sha256"))"
}

cmd_importer_image() {
	local fichier="${1:-}"
	[[ -f "$fichier" && -f "$fichier.sha256" ]] || mourir "fichier ou empreinte .sha256 absent(e)"
	exiger_commande zstd sha256sum
	(cd "$(dirname "$fichier")" && sha256sum -c "$(basename "$fichier").sha256") || mourir "empreinte SHA-256 invalide : fichier altéré"
	zstd -dc "$fichier" | docker load
	info "images importées depuis $fichier"
}

# ------------------------------------------------------------------------------------

COMMANDE="${1:-}"
[[ -n "$COMMANDE" ]] || usage
shift
OUI=0

if [[ "$COMMANDE" == importer-image ]]; then
	cmd_importer_image "$@"
	exit 0
fi

ENVIRONNEMENT="${1:-}"
verifier_env "$ENVIRONNEMENT"
shift
BASE="/opt/pilot/$ENVIRONNEMENT"
VERSION_CIBLE=""

[[ "$(id -u)" -eq 0 ]] || mourir "à lancer avec sudo (accès Docker, /etc/pilot, /srv/pilot)" 77
exiger_commande docker curl flock

# Une seule opération de déploiement à la fois par environnement
exec 9>"/run/lock/pilot-$ENVIRONNEMENT-deploiement.lock"
flock -n 9 || mourir "une autre opération de déploiement est en cours sur $ENVIRONNEMENT" 75

case "$COMMANDE" in
preparer | publier | retour | exporter-image)
	VERSION_CIBLE="${1:-}"
	verifier_version "$VERSION_CIBLE"
	shift
	;;
esac

case "$COMMANDE" in
preparer) cmd_preparer "$@" ;;
publier) cmd_publier "$@" ;;
retour) cmd_retour "$@" ;;
etat) cmd_etat ;;
exporter-image) cmd_exporter_image "$@" ;;
*) usage ;;
esac
