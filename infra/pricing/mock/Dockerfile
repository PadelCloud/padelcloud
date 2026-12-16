# Contexto de build: la raíz del repositorio (docs/infra/README.md).
# docker build -f infra/pricing/mock/Dockerfile -t space-mock .
FROM node:24-alpine
ENV NODE_ENV=production
ENV PRICING_FILE=/app/PadelCloud.yml
WORKDIR /app

COPY infra/pricing/mock/package.json infra/pricing/mock/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY infra/pricing/mock/src ./src
COPY infra/pricing/PadelCloud.yml ./PadelCloud.yml

USER node
EXPOSE 5403
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:5403/api/v1/healthcheck || exit 1
CMD ["node", "src/server.js"]
