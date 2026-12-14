FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY services/partidos/package.json services/partidos/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY services/partidos/src ./src

USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1
CMD ["node", "src/server.js"]
