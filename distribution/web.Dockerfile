# Image « web » : la console (/), la page téléphone (/telephone/) et le passage vers le service (/v1/*),
# sur le port 6000. Construite par .github/workflows/release.yml (ghcr.io/hyunsuke/aether-web).
#
#   docker build -f distribution/web.Dockerfile .
FROM node:24-alpine AS construction
WORKDIR /src
# Le service est à la même adresse que les pages (VITE_API_URL=/).
ENV VITE_API_URL=/
COPY ui ./ui
COPY console/package.json console/package-lock.json ./console/
COPY phone/package.json phone/package-lock.json ./phone/
RUN npm ci --prefix console --ignore-scripts && npm ci --prefix phone --ignore-scripts
COPY console ./console
COPY phone ./phone
RUN npm run build --prefix console \
 && AETHER_BASE=/telephone/ npm run build --prefix phone

FROM caddy:2-alpine
COPY distribution/Caddyfile /etc/caddy/Caddyfile
COPY --from=construction /src/console/dist /srv/console
COPY --from=construction /src/phone/dist /srv/telephone
# Site public (démo de la facture, scan gratuit, présentation) : pages statiques, mêmes chemins que dans le dépôt
# (/site/demo/, /site/scan/) pour que « ../../ui/ » marche aussi sur le Mac.
# Seulement les pages et ce qu'elles chargent : pas les README ni le lexique, qui sont internes.
COPY site/demo/index.html /srv/pub/site/demo/
COPY site/scan/index.html site/scan/resultat.html /srv/pub/site/scan/
COPY site/pres/index.html site/pres/aether-pitch.pdf site/pres/diapo-*.jpg /srv/pub/site/pres/
COPY site/video/index.html site/video/apercu.jpg site/video/aether-parcours.mp4 /srv/pub/site/video/
COPY ui/tokens.css ui/components.css ui/logo.svg /srv/pub/ui/
EXPOSE 6000

# wget de busybox (et non fetch de Node) : le port 6000 passe.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=2s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:6000/ || exit 1

LABEL org.opencontainers.image.title="Aether web" \
      org.opencontainers.image.description="Console, page téléphone et accès au service Aether, port 6000" \
      org.opencontainers.image.source="https://github.com/Hyunsuke/Aether"
