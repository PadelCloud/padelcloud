const client = require('prom-client');
const config = require('../config');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const PREFIXES = config.services.flatMap((s) => s.prefixes);

// Las peticiones proxy no tienen req.route: se etiqueta por el prefijo de servicio
// para que la cardinalidad de las etiquetas no dependa de la URL del cliente.
function routeLabel(req) {
  if (req.route) return req.baseUrl + req.route.path;
  return PREFIXES.find((p) => req.path === p || req.path.startsWith(`${p}/`)) || 'unmatched';
}

const labelNames = ['method', 'route', 'status'];
const httpRequests = new client.Counter({
  name: 'http_requests_total',
  help: 'Peticiones HTTP atendidas',
  labelNames,
  registers: [register],
});
const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duración de las peticiones HTTP en segundos',
  labelNames,
  registers: [register],
});

function metricsMiddleware(req, res, next) {
  const stopTimer = httpDuration.startTimer();
  res.on('finish', () => {
    const labels = { method: req.method, route: routeLabel(req), status: res.statusCode };
    httpRequests.inc(labels);
    stopTimer(labels);
  });
  next();
}

async function metricsHandler(req, res) {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
}

module.exports = { register, metricsMiddleware, metricsHandler };
