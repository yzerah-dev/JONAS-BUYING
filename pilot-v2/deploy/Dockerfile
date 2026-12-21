# syntax=docker/dockerfile:1.7
# =============================================================================
# Jonas Pilot V2 — image applicative (API + worker), construite depuis pilot-v2/
#
#   Contexte de construction : le dossier pilot-v2/ (parent de deploy/)
#   docker build -f deploy/Dockerfile --target execution -t jonas-pilot-api:<version> .
#   (en pratique : ./deploy/deployer.sh preparer <env> <version>)
#
# Étapes :
#   1. dependances  : npm ci complet (outils de construction inclus)
#   2. construction : npm run build -> dist/ (front) + dist-api/server.mjs (API)
#   3. prod-deps    : npm ci --omit=dev (uniquement les dépendances d'exécution)
#   4. execution    : distroless Node 22, utilisateur non-root (65532), sans shell
#
# Le front (dist/) est embarqué dans /app/web : il n'est PAS servi par Node,
# deployer.sh l'extrait vers /srv/pilot/<env>/versions/<version> pour Caddy.
# Ainsi la même image (même empreinte) passe de la beta à la prod.
# =============================================================================

ARG NODE_IMAGE=node:22-bookworm-slim
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs22-debian12:nonroot

# --- 1. Dépendances complètes -------------------------------------------------
FROM ${NODE_IMAGE} AS dependances
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    npm_config_audit=false \
    npm_config_fund=false \
    npm_config_update_notifier=false
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# --- 2. Construction -----------------------------------------------------------
FROM dependances AS construction
COPY . .
RUN npm run build
# Préparation de l'arborescence finale dans /sortie :
#  - dist-api/ (API + worker), db/ (migrations SQL et référentiels), web/ (front)
#  - si un script de migration CLI existe, il est empaqueté en dist-api/migrate.mjs
#    (le service compose "migration" l'utilise ; sinon l'API doit migrer au démarrage)
RUN set -eu; \
    test -f dist-api/server.mjs || { echo "dist-api/server.mjs absent : build API en échec" >&2; exit 1; }; \
    test -f dist/index.html     || { echo "dist/index.html absent : build front en échec" >&2; exit 1; }; \
    if [ -f server/cli/migrate.ts ]; then \
      npx esbuild server/cli/migrate.ts --bundle --platform=node --format=esm --target=node22 \
        --packages=external --outfile=dist-api/migrate.mjs; \
    fi; \
    mkdir -p /sortie/app /sortie/data/fichiers; \
    cp -a dist-api /sortie/app/dist-api; \
    cp -a dist /sortie/app/web; \
    if [ -d db ]; then cp -a db /sortie/app/db; fi; \
    cp package.json /sortie/app/package.json

# --- 3. Dépendances d'exécution uniquement ------------------------------------
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
ENV npm_config_audit=false npm_config_fund=false npm_config_update_notifier=false
COPY package.json package-lock.json ./
# --ignore-scripts : aucun script d'installation tiers n'est exécuté pour l'image finale
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --ignore-scripts

# --- 4. Image d'exécution -----------------------------------------------------
FROM ${RUNTIME_IMAGE} AS execution
ARG PILOT_VERSION=inconnue
LABEL org.opencontainers.image.title="jonas-pilot-api" \
      org.opencontainers.image.description="Jonas Pilot V2 — API et worker" \
      org.opencontainers.image.vendor="Jonas France" \
      org.opencontainers.image.version="${PILOT_VERSION}"
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    FILES_DIR=/data/fichiers \
    PILOT_MIGRATIONS_DIR=/app/db/migrations \
    PILOT_VERSION=${PILOT_VERSION} \
    TZ=Europe/Paris
COPY --from=prod-deps   --chown=0:0         /app/node_modules ./node_modules
COPY --from=construction --chown=0:0        /sortie/app/      ./
COPY --chown=0:0 deploy/docker/lancer.mjs   ./lancer.mjs
# Dossier des fichiers déposés : seul emplacement inscriptible (volume), propriété de l'utilisateur non-root
COPY --from=construction --chown=65532:65532 /sortie/data/ /data/
USER 65532:65532
EXPOSE 8080
# Le point d'entrée de l'image distroless est déjà /nodejs/bin/node
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["lancer.mjs"]
