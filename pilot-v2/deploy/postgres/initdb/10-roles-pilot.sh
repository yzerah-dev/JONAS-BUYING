#!/usr/bin/env bash
# =============================================================================
# Jonas Pilot V2 — initialisation des rôles et de la base (premier démarrage UNIQUEMENT)
#
# Exécuté par le point d'entrée officiel de PostgreSQL lorsque le volume pg_data
# est vide. Les mots de passe sont lus dans les secrets Docker par psql lui-même
# (\set ... `cat ...`) : ils n'apparaissent pas dans la liste des processus, et la
# journalisation des requêtes est coupée pour la session (sinon log_statement = 'ddl'
# écrirait les CREATE ROLE ... PASSWORD en clair dans les journaux).
#
# Rôles créés :
#   pilot_app          propriétaire de la base "pilot" (API, worker, migrations)
#                      sans superutilisateur, sans création de base ni de rôle
#   pilot_supervision  lecture des statistiques (pg_monitor) pour postgres_exporter
# Le corps s'exécute dans un sous-shell : sans effet de bord si le point d'entrée
# officiel « source » ce fichier au lieu de l'exécuter (bit exécutable perdu).
# =============================================================================
(
set -euo pipefail

for secret in pg_app_password pg_supervision_password; do
	if [[ ! -s "/run/secrets/$secret" ]]; then
		echo "[init-pilot] secret manquant ou vide : /run/secrets/$secret" >&2
		exit 1
	fi
done

psql -v ON_ERROR_STOP=1 --no-psqlrc --username postgres --dbname postgres <<'SQL'
-- postgresql.conf journalise le DDL (log_statement = 'ddl') : sans ces deux lignes, les
-- CREATE ROLE ... PASSWORD apparaîtraient EN CLAIR dans les journaux (vérifié sur banc).
SET log_statement = 'none';
SET log_min_duration_statement = -1;
\set mdp_app `cat /run/secrets/pg_app_password`
\set mdp_supervision `cat /run/secrets/pg_supervision_password`

CREATE ROLE pilot_app LOGIN PASSWORD :'mdp_app'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 80;
CREATE ROLE pilot_supervision LOGIN PASSWORD :'mdp_supervision'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 3;
GRANT pg_monitor TO pilot_supervision;

-- template0 : la base hérite de la collation ICU fr-FR définie à l'initdb
CREATE DATABASE pilot OWNER pilot_app TEMPLATE template0;
REVOKE ALL ON DATABASE pilot FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE pilot TO pilot_app;
GRANT CONNECT ON DATABASE pilot TO pilot_supervision;
REVOKE ALL ON DATABASE postgres FROM PUBLIC;
GRANT CONNECT ON DATABASE postgres TO pilot_supervision;
SQL

psql -v ON_ERROR_STOP=1 --no-psqlrc --username postgres --dbname pilot <<'SQL'
-- Personne ne crée d'objets dans le schéma public hormis le propriétaire de la base
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO pilot_app;
-- Statistiques des requêtes (diagnostic des lenteurs)
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SQL

echo "[init-pilot] rôles pilot_app / pilot_supervision et base pilot créés"
)
