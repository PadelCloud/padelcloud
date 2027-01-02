const client = require('prom-client');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

// Mismos nombres y etiquetas que el resto de servicios (infra/monitoring/README.md) para el panel general.
const httpLabels = ['method', 'route', 'status'];

const requestsTotal = new client.Counter({
  name: 'http_requests_total',
  help: 'Total de peticiones HTTP atendidas',
  labelNames: httpLabels,
  registers: [register],
});

const requestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duración de las peticiones HTTP en segundos',
  labelNames: httpLabels,
  registers: [register],
});

/**
 * Express deshace `req.baseUrl` cuando la petición sale del router con un error: el prefijo del recurso se guarda
 * al entrar, para que los errores lleven la misma ruta que los aciertos.
 */
function guardarPrefijo(req, res, next) {
  req.prefijoRuta = req.baseUrl;
  next();
}

/**
 * Patrón de la ruta (/api/v1/partidos/:id), no la URL real, para no crear una serie por cada id.
 * Un 401 no llega a ninguna ruta: se queda en el prefijo.
 */
function routeLabel(req) {
  const ruta = (req.prefijoRuta ?? req.baseUrl) + (req.route?.path ?? '');
  return ruta.replace(/(.)\/$/, '$1') || 'unmatched';
}

function httpMetrics(req, res, next) {
  const endTimer = requestDuration.startTimer();
  res.on('finish', () => {
    const labels = { method: req.method, route: routeLabel(req), status: String(res.statusCode) };
    requestsTotal.inc(labels);
    endTimer(labels);
  });
  next();
}

async function metricsEndpoint(req, res) {
  res.type(register.contentType).send(await register.metrics());
}

module.exports = { register, httpMetrics, guardarPrefijo, metricsEndpoint };
