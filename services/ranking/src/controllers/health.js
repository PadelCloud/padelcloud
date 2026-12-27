const db = require('../db');
const { json } = require('../http');
const { version } = require('../../package.json');

/**
 * `GET /health`, público. La conexión a Mongo se abre en la primera petición (db.js), así que se intenta conectar
 * en vez de mirar solo el estado: si no responde → 503, igual que el `/health` de Partidos.
 */
async function getHealth(req) {
  const mongo = await db.conectar().then(() => 'ok', () => 'down');
  const ok = mongo === 'ok';
  return json(
    ok ? 200 : 503,
    { status: ok ? 'ok' : 'degraded', service: 'ranking', version, checks: { mongo } },
    req.requestId,
  );
}

module.exports = { getHealth };
