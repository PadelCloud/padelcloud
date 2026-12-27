const config = require('../config');
const { createHttpClient } = require('./http');

/**
 * Llamada a la Lambda de Ranking (comunicacion.md §7.4): 5 s de timeout por el arranque en frío y `x-api-key`.
 * Ningún 4xx de la Lambda es culpa del usuario (p. ej. 401 = `x-api-key` mal puesta): todos son fallo de integración → 500.
 */
const client = createHttpClient({
  name: 'ranking',
  baseUrl: config.ranking.url,
  timeout: 5000,
  headers: { 'x-api-key': config.ranking.apiKey },
  userErrors: {},
});

/**
 * `POST /elo { partidoId, clubId, parejas, ganadora }` → `{ partidoId, calculadoEn, elos: [{ jugadorId, elo }] }`.
 * Idempotente: si se repite, la Lambda devuelve lo mismo, también el `calculadoEn`, que es el `occurredAt` de
 * `elo.actualizado` (docs/ranking §2). Solo se reenvía el X-Request-Id: la Lambda no usa el JWT.
 */
const calcularElo = (datos, { requestId } = {}) => client.request({ method: 'POST', path: '/elo', body: datos, ctx: { requestId } });

module.exports = { calcularElo, circuit: client.circuit };
