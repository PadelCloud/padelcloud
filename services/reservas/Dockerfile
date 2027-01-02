# Se construye con la raíz del repo como contexto (lo exige Kubero, ver docs/infra/README.md):
#   docker build -f services/reservas/Dockerfile -t reservas .
FROM node:24-alpine

ENV NODE_ENV=production
WORKDIR /app

# Primero solo las dependencias: si no cambia package*.json, Docker reutiliza esta capa
# y no vuelve a instalar nada al cambiar el código.
COPY services/reservas/package.json services/reservas/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY services/reservas/src ./src
COPY services/reservas/openapi.yaml ./

# No ejecutar como root dentro del contenedor.
USER node

EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://localhost:${PORT:-3000}/health" > /dev/null || exit 1

# Forma exec (JSON): node es el proceso principal y recibe el SIGTERM de `docker stop`.
CMD ["node", "src/server.js"]
