# Contexto de build: la raíz del repo, como en Kubero (docs/infra/README.md).
#   docker build -f services/clubes/Dockerfile -t clubes .
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY services/clubes/package.json services/clubes/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY services/clubes/src ./src
COPY services/clubes/openapi.yaml ./
# Planes, precios y límites para la suscripción (B7): el mismo pricing que tiene cargado SPACE.
COPY infra/pricing/PadelCloud.yml ./
ENV PRICING_FILE=/app/PadelCloud.yml

USER node
EXPOSE 3000
# /health da 503 sin Mongo o sin RabbitMQ: sirve de readiness, no para reiniciar el contenedor.
# Para liveness (la sonda de Kubero) está /health/live.
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://localhost:${PORT:-3000}/health" || exit 1
CMD ["node", "src/server.js"]
