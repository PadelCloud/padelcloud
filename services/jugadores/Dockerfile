FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY services/jugadores/package.json services/jugadores/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY services/jugadores/src ./src
COPY services/jugadores/scripts ./scripts
COPY services/jugadores/openapi.yaml ./

USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1
CMD ["node", "src/server.js"]
