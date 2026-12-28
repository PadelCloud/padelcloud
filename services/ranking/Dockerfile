# Plan B de la Lambda (docs/ranking §2): el mismo handler servido por HTTP con src/local.js.
# Se usa en el compose, en los tests out-of-process y si AWS Lambda no está disponible.
# MONGO_URL tiene que ser un replica set: POST /elo usa transacciones.
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY services/ranking/package.json services/ranking/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY services/ranking/src ./src

USER node
ENV PORT=3010
EXPOSE 3010
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3010/health || exit 1
CMD ["node", "src/local.js"]
