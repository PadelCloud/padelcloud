const { parseRequest, errorResponse } = require('./http');
const { AppError } = require('./errors');
const { postElo } = require('./controllers/elo');
const { getHealth } = require('./controllers/health');

/** Rutas de la Lambda por `MÉTODO /ruta`. T31 añade `GET /ranking`. */
const ROUTES = {
  'POST /elo': postElo,
  'GET /health': getHealth,
};

/**
 * Entrada de la Lambda (evento de Function URL, payload 2.0). Solo enruta y convierte los errores en respuestas:
 * la lógica está en los controladores y servicios. El adaptador del plan B (`local.js`) llama a esta misma función.
 */
async function handler(event) {
  const req = parseRequest(event);
  try {
    const route = ROUTES[`${req.method} ${req.path}`];
    if (!route) throw new AppError(404, 'NOT_FOUND', 'El recurso no existe');
    return await route(req);
  } catch (err) {
    return errorResponse(err, req.requestId);
  }
}

module.exports = { handler };
