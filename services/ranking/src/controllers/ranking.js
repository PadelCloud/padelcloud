const { json } = require('../http');
const { validarConsulta } = require('../validation/ranking');
const rankingService = require('../services/ranking');

/** `GET /api/v1/ranking` (comunicacion.md §7.5), público: la página en el cuerpo y el total en `X-Total-Count`. */
async function getRanking(req) {
  const { items, total } = await rankingService.consultar(validarConsulta(req.query), req.requestId);
  return json(200, items, req.requestId, { 'x-total-count': String(total) });
}

module.exports = { getRanking };
