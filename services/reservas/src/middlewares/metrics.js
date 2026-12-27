// Métricas Prometheus: las por defecto de Node + contador y duración de peticiones HTTP.
const client = require('prom-client');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const labelNames = ['method', 'route', 'status'];

const httpRequestsTotal = new client.Counter({
  name: 'http_requests_total',
  help: 'Peticiones HTTP recibidas',
  labelNames,
  registers: [register],
});

const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duración de las peticiones HTTP en segundos',
  labelNames,
  registers: [register],
});

// La ruta con parámetros (/api/v1/reservas/:id), no la URL real: si se usara la URL,
// cada id crearía una serie nueva en Prometheus.
function routeLabel(req) {
  if (!req.route) return 'unmatched';
  return (req.baseUrl + req.route.path).replace(/(.)\/$/, '$1');
}

function metricsMiddleware(req, res, next) {
  const stopTimer = httpRequestDuration.startTimer();
  res.on('finish', () => {
    const labels = { method: req.method, route: routeLabel(req), status: res.statusCode };
    httpRequestsTotal.inc(labels);
    stopTimer(labels);
  });
  next();
}

async function metricsHandler(req, res) {
  res.set('Content-Type', register.contentType);
  res.send(await register.metrics());
}

module.exports = { register, metricsMiddleware, metricsHandler };
