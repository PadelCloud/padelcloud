// Métricas Prometheus: las por defecto de Node, contador y duración de peticiones HTTP y
// estado de los circuit breakers. Las de negocio las define cada módulo con este `register`.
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

const circuitoEstado = new client.Gauge({
  name: 'circuito_estado',
  help: 'Circuit breaker de cada dependencia: 0 cerrado, 1 semiabierto, 2 abierto',
  labelNames: ['dependencia'],
  registers: [register],
});
const ESTADOS_CIRCUITO = { close: 0, halfOpen: 1, open: 2 };

// Cada cliente la llama al crear su breaker de opossum.
function seguirCircuito(dependencia, breaker) {
  circuitoEstado.set({ dependencia }, ESTADOS_CIRCUITO.close);
  for (const [evento, valor] of Object.entries(ESTADOS_CIRCUITO)) {
    breaker.on(evento, () => circuitoEstado.set({ dependencia }, valor));
  }
}

// Crea a 0 las series que se conocen de antemano, p. ej. { type: [...], resultado: [...] }. Una
// que nace ya en 1 no cuenta en increase() de Prometheus: no tiene una muestra anterior.
function iniciarSeries(contador, valores) {
  const combinar = (series, [etiqueta, posibles]) =>
    series.flatMap((serie) => posibles.map((valor) => ({ ...serie, [etiqueta]: valor })));
  for (const serie of Object.entries(valores).reduce(combinar, [{}])) contador.inc(serie, 0);
}

// Express deshace req.baseUrl cuando la petición sale del router con un error (404, 409…): el
// prefijo se guarda al entrar, para que los errores lleven la misma ruta que los aciertos.
function guardarPrefijo(req, res, next) {
  req.prefijoRuta = req.baseUrl;
  next();
}

// La ruta con parámetros (/api/v1/reservas/:id), no la URL real: si se usara la URL,
// cada id crearía una serie nueva en Prometheus. Un 401 no llega a ninguna ruta: queda el prefijo.
function routeLabel(req) {
  const ruta = (req.prefijoRuta ?? req.baseUrl) + (req.route?.path ?? '');
  return ruta.replace(/(.)\/$/, '$1') || 'unmatched';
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

module.exports = { register, metricsMiddleware, metricsHandler, guardarPrefijo, iniciarSeries, seguirCircuito };
