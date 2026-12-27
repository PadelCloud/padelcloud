const mongoose = require('mongoose');
const db = require('../db');
const { json } = require('../http');
const { version } = require('../../package.json');

const CONNECTED = 1;

/**
 * `GET /health`, público. La conexión a Mongo se abre en la primera petición (db.js), así que primero se intenta
 * conectar. Después se mira el estado real, como en el `/health` de Partidos: `conectar()` devuelve la promesa ya
 * resuelta de la primera vez y no vería una caída posterior. Si Mongo no está → 503.
 */
async function getHealth(req) {
  const conectado = await db.conectar().then(() => mongoose.connection.readyState === CONNECTED, () => false);
  const mongo = conectado ? 'ok' : 'down';
  return json(
    conectado ? 200 : 503,
    { status: conectado ? 'ok' : 'degraded', service: 'ranking', version, checks: { mongo } },
    req.requestId,
  );
}

module.exports = { getHealth };
