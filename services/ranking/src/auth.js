const { timingSafeEqual } = require('node:crypto');
const config = require('./config');
const { AppError } = require('./errors');

/**
 * Solo Partidos puede llamar a `POST /elo`: cabecera `x-api-key` igual a `RANKING_API_KEY` (comunicacion.md §6.1).
 * Se compara en tiempo constante. Si falta o no coincide → 401 `UNAUTHORIZED`.
 */
function checkApiKey(headers) {
  const given = Buffer.from(headers['x-api-key'] ?? '');
  const expected = Buffer.from(config.apiKey);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new AppError(401, 'UNAUTHORIZED', 'Falta la cabecera x-api-key o no es válida');
  }
}

module.exports = { checkApiKey };
