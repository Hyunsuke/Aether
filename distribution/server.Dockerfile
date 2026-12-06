# Image du serveur Aether (le MVP de server/) : publiée sur ghcr.io/hyunsuke/aether-server
# à chaque fusion sur main (.github/workflows/release.yml).
#
# Construire à la main, depuis la racine du dépôt :
#   docker build -f distribution/server.Dockerfile -t aether-server server
#
# À FAIRE quand le backend de Patrick (backend/, #10) aura son serveur : publier aussi son image.
# La CI le signale toute seule (job « Distribution », script .github/ci/backend-pret.sh).

FROM node:24-alpine

ENV NODE_ENV=production \
    AETHER_HOME=/data \
    AETHER_PORT=6000

WORKDIR /app
# Le serveur n'a aucune dépendance npm : ses fichiers suffisent.
COPY --chown=node:node . .
RUN rm -rf node_modules ./*.test.mjs && mkdir -p /data && chown node:node /data

USER node
# Jeton, configuration et journal des actions : à garder d'une mise à jour à l'autre.
VOLUME ["/data"]
# Port 6000 : celui de la machine qui héberge (Mac mini), et celui que vise le tunnel Cloudflare.
EXPOSE 6000

# « / » renvoie vers la console : une réponse 302 suffit à dire que le serveur tourne.
# http.get et non fetch : fetch refuse le port 6000, comme les navigateurs (« bad port », réservé à X11).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=2s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:' + process.env.AETHER_PORT + '/', (r) => process.exit(r.statusCode === 302 ? 0 : 1)).on('error', () => process.exit(1))"

LABEL org.opencontainers.image.title="Aether server" \
      org.opencontainers.image.description="Serveur Aether : règles, validation sur le téléphone, journal, console web" \
      org.opencontainers.image.source="https://github.com/Hyunsuke/Aether"

CMD ["node", "index.mjs"]
