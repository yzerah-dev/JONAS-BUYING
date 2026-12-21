#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — export logique quotidien de la base, chiffré avec age
#
# S'exécute : DANS le conteneur jetable « backup »
# Produit dans /donnees/exports (= /var/lib/pilot/<env>/exports sur l'hôte) :
#   pilot-<env>-<horodatage>.dump.age        pg_dump format « custom » (zstd), chiffré
#   pilot-<env>-<horodatage>-roles.sql.age   rôles et droits (sans mots de passe), chiffré
#   *.sha256                                 empreintes des fichiers chiffrés
# Chiffrement pour les clés PUBLIQUES age de AGE_DESTINATAIRES : la clé privée n'est
# jamais sur le serveur (coffre Jonas). Un vol du serveur ne permet pas de lire les exports.
# Ces fichiers sont ensuite emportés par la sauvegarde restic horaire (bucket immuable).
#
# Intérêt : copie indépendante de pgBackRest, restaurable sur n'importe quel PostgreSQL
# ≥ 16 (changement de version, extraction d'une table, réversibilité des données).
# =============================================================================
set -euo pipefail
ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=commun.sh
source "$ICI/commun.sh"

exiger_commande pg_dump pg_dumpall age gosu sha256sum
exiger_variable PILOT_ENV AGE_DESTINATAIRES

DOSSIER=/donnees/exports
RETENTION="${EXPORT_RETENTION_JOURS:-7}"
SOCKET=/var/run/postgresql
[[ -d "$DOSSIER" && -w "$DOSSIER" ]] || mourir "dossier d'export absent ou non inscriptible : $DOSSIER"

destinataires=()
for cle in $AGE_DESTINATAIRES; do
	[[ "$cle" == age1* ]] || mourir "clé publique age invalide : $cle"
	destinataires+=(-r "$cle")
done

horodatage="$(date +%Y%m%d-%H%M%S)"
base="$DOSSIER/pilot-$PILOT_ENV-$horodatage"
debut=$SECONDS
umask 077

nettoyer_partiels() { rm -f "$base".dump.age.partiel "$base"-roles.sql.age.partiel; }
trap nettoyer_partiels EXIT

info "export logique de la base pilot -> $(basename "$base").dump.age"
en_tant_que_postgres pg_dump --host="$SOCKET" --username=postgres --dbname=pilot \
	--format=custom --compress=zstd:6 --no-password |
	age "${destinataires[@]}" >"$base.dump.age.partiel"

info "export des rôles et droits (sans mots de passe)"
en_tant_que_postgres pg_dumpall --host="$SOCKET" --username=postgres --globals-only \
	--no-role-passwords --no-password |
	age "${destinataires[@]}" >"$base-roles.sql.age.partiel"

for f in "$base.dump.age.partiel" "$base-roles.sql.age.partiel"; do
	[[ "$(head -c 21 "$f")" == "age-encryption.org/v1" ]] || mourir "fichier chiffré invalide : $f"
done
taille=$(stat -c %s "$base.dump.age.partiel")
((taille > 1024)) || mourir "export anormalement petit ($taille octets)"

mv -f "$base.dump.age.partiel" "$base.dump.age"
mv -f "$base-roles.sql.age.partiel" "$base-roles.sql.age"
(cd "$DOSSIER" && sha256sum "$(basename "$base").dump.age" "$(basename "$base")-roles.sql.age" >"$(basename "$base").sha256")
chmod 0640 "$base".dump.age "$base"-roles.sql.age "$base".sha256

info "rétention locale : suppression des exports de plus de $RETENTION jours (copies conservées dans restic)"
find "$DOSSIER" -maxdepth 1 -type f -name "pilot-$PILOT_ENV-*" -mtime +"$RETENTION" -print -delete

info "export terminé : $(numfmt --to=iec "$taille") en $(duree_lisible $((SECONDS - debut)))"
