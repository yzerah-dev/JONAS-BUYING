# shellcheck shell=bash
# =============================================================================
# Jonas Pilot V2 — fonctions communes aux scripts d'exploitation (à « sourcer »)
#
# Journalisation horodatée sur la sortie d'erreur (captée par systemd/journald ou
# docker), piège d'erreur indiquant la ligne en échec, écriture atomique des
# métriques lues par node_exporter (collecteur « textfile »).
# =============================================================================

PILOT_SCRIPT="${PILOT_SCRIPT:-$(basename "${BASH_SOURCE[1]:-$0}")}"

journal() { printf '%s [%s] %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$PILOT_SCRIPT" "$*" >&2; }
info() { journal "INFO   $*"; }
alerte() { journal "ALERTE $*"; }
erreur() { journal "ERREUR $*"; }

# mourir "message" [code]
mourir() {
	erreur "$1"
	exit "${2:-1}"
}

piege_erreur() {
	local code=$?
	erreur "échec (code $code) ligne ${BASH_LINENO[0]} : ${BASH_COMMAND}"
	return "$code"
}
set -o errtrace
trap piege_erreur ERR

exiger_commande() {
	local c
	for c in "$@"; do
		command -v "$c" >/dev/null 2>&1 || mourir "commande requise absente : $c" 69
	done
}

exiger_variable() {
	local v
	for v in "$@"; do
		if [[ -z "${!v:-}" || "${!v}" == "non-configure" || "${!v}" == *CHANGE_ME* ]]; then
			mourir "variable non configurée : $v" 78
		fi
	done
}

# Exécute une commande sous l'utilisateur postgres (uid 999) si l'on est root
en_tant_que_postgres() {
	if [[ "$(id -u)" -eq 0 ]]; then
		gosu postgres "$@"
	else
		"$@"
	fi
}

# Écriture atomique d'un fichier de métriques (contenu sur l'entrée standard)
ecrire_metrique() {
	local cible="$1" tmp
	tmp="$(mktemp "${cible}.XXXXXX")"
	cat >"$tmp"
	chmod 0644 "$tmp"
	mv -f "$tmp" "$cible"
}

# Durée lisible
duree_lisible() {
	local s="$1"
	printf '%dh%02dm%02ds' $((s / 3600)) $((s % 3600 / 60)) $((s % 60))
}
