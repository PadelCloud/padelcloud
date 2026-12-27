const client = require('prom-client');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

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

// Express deshace req.baseUrl cuando la petición sale del router con un error (401, 404…): se guarda al entrar.
function routeBase(req, _res, next) {
  req.routeBase = req.baseUrl;
  next();
}

function metricsMiddleware(req, res, next) {
  const stopTimer = httpDuration.startTimer();
  res.on('finish', () => {
    const route = req.route ? (req.routeBase ?? req.baseUrl) + req.route.path : 'unmatched';
    const labels = { method: req.method, route, status: res.statusCode };
    httpRequests.inc(labels);
    stopTimer(labels);
  });
  next();
}

async function metricsHandler(req, res) {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
}

module.exports = { register, metricsMiddleware, metricsHandler, routeBase };
