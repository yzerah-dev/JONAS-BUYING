# =============================================================================
# Jonas Pilot V2 — Caddy (reverse proxy, TLS Let's Encrypt automatique)
# Construit avec le module de limitation de débit (rate_limit), absent de l'image officielle.
# Le module est figé sur un commit précis (pseudo-version Go) pour une construction reproductible.
# =============================================================================
ARG CADDY_VERSION=2.11
FROM caddy:${CADDY_VERSION}-builder AS construction
# mholt/caddy-ratelimit, commit 5625512f24f6 (2026-06-12) — mettre à jour après revue
RUN xcaddy build \
      --with github.com/mholt/caddy-ratelimit@v0.1.1-0.20260612195517-5625512f24f6

FROM caddy:${CADDY_VERSION}
COPY --from=construction /usr/bin/caddy /usr/bin/caddy
# Vérification à la construction : le module doit être présent
RUN caddy list-modules | grep -q '^http.handlers.rate_limit$'
