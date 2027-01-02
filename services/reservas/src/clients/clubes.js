// Clubes (P2): solo para la pista que falta en PistaMV (comunicacion.md §7.3). Ruta pública.
const config = require('../config');
const { seguirCircuito } = require('../middlewares/metrics');
const { createHttpClient, RespuestaError } = require('./http');

const http = createHttpClient({ nombre: 'Clubes', baseUrl: config.clubesUrl });
seguirCircuito('clubes', http.breaker);

// Devuelve la pista, o null si no existe.
async function obtenerPista(clubId, pistaId) {
  try {
    return await http.get(`/api/v1/clubes/${clubId}/pistas/${pistaId}`);
  } catch (err) {
    if (err instanceof RespuestaError && err.status === 404) return null;
    throw err;
  }
}

module.exports = { obtenerPista, breaker: http.breaker };
