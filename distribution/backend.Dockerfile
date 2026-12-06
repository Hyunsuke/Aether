# Image du service Aether (backend/) : comptes, entreprises, postes, décisions. Construite par
# .github/workflows/release.yml (ghcr.io/hyunsuke/aether-backend), lancée par distribution/compose.yml.
#
#   docker build -f distribution/backend.Dockerfile backend
FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production \
    PORT=4900 \
    AETHER_DONNEES=/data

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY src ./src
COPY migrations ./migrations

# Clés des notifications push, créées au premier démarrage (src/services.ts) : gardées dans un volume.
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 4900

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --start-interval=2s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:4900/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

LABEL org.opencontainers.image.title="Aether backend" \
      org.opencontainers.image.description="Service Aether : comptes, entreprises, postes et décisions" \
      org.opencontainers.image.source="https://github.com/Hyunsuke/Aether"

# Migrations au démarrage (backend/src/server.ts), puis le service.
CMD ["node", "src/server.ts"]
