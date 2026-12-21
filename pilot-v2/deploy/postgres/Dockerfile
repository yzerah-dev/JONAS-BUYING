# =============================================================================
# Jonas Pilot V2 — image PostgreSQL 16 + outils de sauvegarde
#
# Une seule image pour trois usages (même binaire PostgreSQL = restauration fiable) :
#   - service "postgres"     : le serveur (archive_command -> pgBackRest)
#   - service "backup"       : pgBackRest, pg_dump, restic, age (conteneurs jetables)
#   - service "restauration" : restaurations et test mensuel de restauration
#
# Outils : pgBackRest (dépôt PGDG), restic (binaire officiel vérifié par SHA-256),
#          age (chiffrement des exports logiques), rclone (copie hors ligne), jq.
# =============================================================================
ARG PG_IMAGE=postgres:16-bookworm
FROM ${PG_IMAGE}

ARG RESTIC_VERSION=0.18.1
# Empreintes publiées dans SHA256SUMS de la version restic 0.18.1 (vérifiées le 2026-12-20)
ARG RESTIC_SHA256_AMD64=680838f19d67151adba227e1570cdd8af12c19cf1735783ed1ba928bc41f363d
ARG RESTIC_SHA256_ARM64=87f53fddde38764095e9c058a3b31834052c37e5826d2acf34e18923c006bd45

# pgbackrest provient du dépôt apt.postgresql.org déjà configuré dans l'image officielle.
# Les répertoires créés à la fin appartiennent à postgres : les volumes nommés héritent
# de ces droits à leur création (spool d'archivage, test de restauration, instance « côté »).
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
        pgbackrest age rclone jq bzip2 ca-certificates curl; \
    arch="$(dpkg --print-architecture)"; \
    case "$arch" in \
      amd64) sum="${RESTIC_SHA256_AMD64}" ;; \
      arm64) sum="${RESTIC_SHA256_ARM64}" ;; \
      *) echo "architecture non prise en charge : $arch" >&2; exit 1 ;; \
    esac; \
    curl -fsSL -o /tmp/restic.bz2 \
      "https://github.com/restic/restic/releases/download/v${RESTIC_VERSION}/restic_${RESTIC_VERSION}_linux_${arch}.bz2"; \
    echo "${sum}  /tmp/restic.bz2" | sha256sum -c -; \
    bunzip2 /tmp/restic.bz2; \
    install -m 0755 /tmp/restic /usr/local/bin/restic; \
    rm -f /tmp/restic; \
    apt-get purge -y --auto-remove curl bzip2; \
    rm -rf /var/lib/apt/lists/*; \
    restic version; pgbackrest version; age --version; \
    install -d -o postgres -g postgres -m 0750 /var/spool/pgbackrest /restauration-test /var/lib/postgresql/cote; \
    install -d -o root -g root -m 0700 /cache/restic; \
    install -d -o root -g root -m 0755 /etc/pgbackrest

COPY entrypoint-pilot.sh /usr/local/bin/entrypoint-pilot.sh
RUN chmod 0755 /usr/local/bin/entrypoint-pilot.sh

ENTRYPOINT ["entrypoint-pilot.sh"]
CMD ["postgres", "-c", "config_file=/etc/postgresql/postgresql.conf"]
