#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — lanceur des tâches planifiées de sauvegarde (côté HÔTE)
#
#   lancer-tache.sh <env> <tâche>        ex. lancer-tache.sh prod base-diff
#   lancer-tache.sh <env>-<tâche>        (forme utilisée par les unités systemd)
#
# Tâches : base-complete | base-diff | base-incr | fichiers | fichiers-menage |
#          export-logique | test-restauration | verification-fichiers | etat-wal
#
# Chaque tâche s'exécute dans un conteneur JETABLE (« run --rm ») : aucun conteneur
# de sauvegarde permanent, aucun accès au socket Docker depuis un conteneur.
# Résultat publié pour Prometheus (collecteur textfile de node_exporter) :
#   /var/lib/pilot/<env>/metriques/tache_<tâche>.prom
#     pilot_tache_derniere_execution_timestamp_seconds, pilot_tache_dernier_code_retour,
#     pilot_tache_duree_secondes, pilot_tache_derniere_reussite_timestamp_seconds
# Le code de retour de la tâche est renvoyé tel quel (systemd marque l'unité en échec).
# =============================================================================
set -euo pipefail
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PILOT_SCRIPT="lancer-tache"
# shellcheck source=commun.sh
source "$ICI/commun.sh"

if [[ $# -eq 1 && "$1" == *-* ]]; then
	ENVIRONNEMENT="${1%%-*}"
	TACHE="${1#*-}"
elif [[ $# -eq 2 ]]; then
	ENVIRONNEMENT="$1"
	TACHE="$2"
else
	mourir "usage : lancer-tache.sh <env> <tâche>  |  lancer-tache.sh <env>-<tâche>" 64
fi
case "$ENVIRONNEMENT" in beta | prod | dev) ;; *) mourir "environnement inconnu : $ENVIRONNEMENT" 64 ;; esac

PILOT_SH="$ICI/../pilot.sh"
FICHIER_ENV="${PILOT_FICHIER_ENV:-/etc/pilot/$ENVIRONNEMENT/pilot.env}"
DONNEES="$(sed -n 's/^PILOT_DIR_DONNEES=//p' "$FICHIER_ENV" | tail -n 1)"
[[ -n "$DONNEES" ]] || mourir "PILOT_DIR_DONNEES absent de $FICHIER_ENV" 78
METRIQUES="$DONNEES/metriques"
mkdir -p "$METRIQUES"

S=/opt/pilot/sauvegarde
verrou="$TACHE"
case "$TACHE" in
base-complete) commande=(run --rm --no-deps backup "$S/sauvegarde-base.sh" complete) && verrou=base ;;
base-diff) commande=(run --rm --no-deps backup "$S/sauvegarde-base.sh" diff) && verrou=base ;;
base-incr) commande=(run --rm --no-deps backup "$S/sauvegarde-base.sh" incr) && verrou=base ;;
fichiers) commande=(run --rm --no-deps backup "$S/sauvegarde-fichiers.sh" sauvegarde) && verrou=restic ;;
fichiers-menage) commande=(run --rm --no-deps backup "$S/sauvegarde-fichiers.sh" menage) && verrou=restic ;;
verification-fichiers) commande=(run --rm --no-deps backup "$S/sauvegarde-fichiers.sh" verifier 5%) && verrou=restic ;;
export-logique) commande=(run --rm --no-deps backup "$S/export-logique.sh") ;;
test-restauration) commande=(run --rm --no-deps backup "$S/test-restauration.sh") ;;
etat-wal) commande=() ;;
*) mourir "tâche inconnue : $TACHE" 64 ;;
esac

# Pas deux exécutions concurrentes d'une même famille de tâches (dépôt partagé)
exec 9>"/run/lock/pilot-$ENVIRONNEMENT-$verrou.lock"
if ! flock -w 3600 9; then
	mourir "verrou $verrou occupé depuis plus d'une heure : tâche $TACHE abandonnée" 75
fi

info "tâche $TACHE ($ENVIRONNEMENT) : début"
debut=$(date +%s)
set +e
if [[ "$TACHE" == etat-wal ]]; then
	"$ICI/etat-wal.sh" "$ENVIRONNEMENT"
else
	"$PILOT_SH" "$ENVIRONNEMENT" --profile sauvegarde "${commande[@]}"
fi
code=$?
set -e
fin=$(date +%s)

nom_fichier="$METRIQUES/tache_${TACHE//-/_}.prom"
derniere_reussite=0
if [[ -f "$nom_fichier" ]]; then
	derniere_reussite="$(awk '/^pilot_tache_derniere_reussite_timestamp_seconds/ { print $2 }' "$nom_fichier" | tail -n 1)"
	derniere_reussite="${derniere_reussite:-0}"
fi
((code == 0)) && derniere_reussite=$fin

etiquettes="env=\"$ENVIRONNEMENT\",tache=\"$TACHE\""
ecrire_metrique "$nom_fichier" <<EOF
# HELP pilot_tache_derniere_execution_timestamp_seconds Fin de la dernière exécution de la tâche
# TYPE pilot_tache_derniere_execution_timestamp_seconds gauge
pilot_tache_derniere_execution_timestamp_seconds{$etiquettes} $fin
# HELP pilot_tache_dernier_code_retour Code de retour de la dernière exécution (0 = succès)
# TYPE pilot_tache_dernier_code_retour gauge
pilot_tache_dernier_code_retour{$etiquettes} $code
# HELP pilot_tache_duree_secondes Durée de la dernière exécution
# TYPE pilot_tache_duree_secondes gauge
pilot_tache_duree_secondes{$etiquettes} $((fin - debut))
# HELP pilot_tache_derniere_reussite_timestamp_seconds Fin de la dernière exécution réussie
# TYPE pilot_tache_derniere_reussite_timestamp_seconds gauge
pilot_tache_derniere_reussite_timestamp_seconds{$etiquettes} $derniere_reussite
EOF

if ((code == 0)); then
	info "tâche $TACHE ($ENVIRONNEMENT) : RÉUSSIE en $(duree_lisible $((fin - debut)))"
else
	erreur "tâche $TACHE ($ENVIRONNEMENT) : ÉCHEC code $code après $(duree_lisible $((fin - debut)))"
fi
exit "$code"
