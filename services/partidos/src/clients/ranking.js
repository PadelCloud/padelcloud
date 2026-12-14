const config = require('../config');
const { createHttpClient } = require('./http');

/** Llamada a la Lambda de Ranking (comunicacion.md §7.4): 5 s de timeout por el arranque en frío y `x-api-key`. */
const client = createHttpClient({
  name: 'ranking',
  baseUrl: config.ranking.url,
  timeout: 5000,
  headers: { 'x-api-key': config.ranking.apiKey },
});

/**
 * `POST /elo { partidoId, clubId, parejas, ganadora }` → `[{ jugadorId, elo }]`.
 * Solo se reenvía el X-Request-Id: la Lambda no usa el JWT.
 */
const calcularElo = (datos, { requestId } = {}) => client.request({ method: 'POST', path: '/elo', body: datos, ctx: { requestId } });

module.exports = { calcularElo, circuit: client.circuit };
