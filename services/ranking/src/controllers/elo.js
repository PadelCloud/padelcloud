const { checkApiKey } = require('../auth');
const { readJson, json } = require('../http');
const { validarElo } = require('../validation/elo');
const eloService = require('../services/elo');

/** `POST /elo` (comunicacion.md §7.4): primero la `x-api-key`, después el cuerpo. Siempre 200, también si se repite. */
async function postElo(req) {
  checkApiKey(req.headers);
  const datos = validarElo(readJson(req));
  return json(200, await eloService.registrarPartido(datos), req.requestId);
}

module.exports = { postElo };
