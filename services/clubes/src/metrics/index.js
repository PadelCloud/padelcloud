// Registro de métricas de Prometheus de clubes (A8), que GET /metrics publica y Prometheus lee cada
// 15 s. Las métricas HTTP llevan los nombres comunes a todos los servicios (infra/monitoring/README.md);
// las de negocio, nombres propios. Para añadir una métrica, se crea con `registers: [register]`.
const client = require('prom-client');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const counter = (name, help, labelNames = []) => new client.Counter({ name, help, labelNames, registers: [register] });
// Sin `buckets`, los de prom-client (de 5 ms a 10 s); un `buckets: undefined` explícito los anularía.
const histogram = (name, help, labelNames, buckets) =>
  new client.Histogram({ name, help, labelNames, ...(buckets && { buckets }), registers: [register] });

const httpLabels = ['method', 'route', 'status'];

const metrics = {
  httpRequests: counter('http_requests_total', 'Peticiones HTTP atendidas', httpLabels),
  httpDuration: histogram('http_request_duration_seconds', 'Duración de las peticiones HTTP en segundos', httpLabels),
  clubesCreados: counter('clubes_creados_total', 'Clubes dados de alta'),
  clubesEliminados: counter('clubes_eliminados_total', 'Clubes dados de baja'),
  dependencyCalls: counter(
    'dependencia_llamadas_total',
    'Llamadas a dependencias externas (geocoding, SPACE…) por resultado',
    ['dependencia', 'resultado'],
  ),
  // Hasta 2,5 s: el gateway corta a los 3 s (docs/clubes/README.md, rate limit del geocoding).
  dependencyDuration: histogram(
    'dependencia_duracion_segundos',
    'Duración de las llamadas HTTP a dependencias externas en segundos',
    ['dependencia'],
    [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2.5, 5],
  ),
  cacheLookups: counter('cache_consultas_total', 'Consultas a las cachés en memoria, por acierto o fallo', ['cache', 'resultado']),
  eventsPublished: counter('eventos_publicados_total', 'Eventos enviados a RabbitMQ por tipo y resultado', ['type', 'resultado']),
  // Lo actualiza el relay en cada pasada: leer /metrics no consulta Mongo.
  outboxPending: new client.Gauge({
    name: 'outbox_eventos_pendientes',
    help: 'Eventos del outbox que aún no ha aceptado RabbitMQ (último recuento del relay)',
    registers: [register],
  }),
};

const breakerState = new client.Gauge({
  name: 'circuito_estado',
  help: 'Circuit breaker de cada dependencia: 0 cerrado, 1 semiabierto, 2 abierto',
  labelNames: ['dependencia'],
  registers: [register],
});

const BREAKER_STATES = { close: 0, halfOpen: 1, open: 2 };

// Crea a 0 las series que se conocen de antemano. Una serie que nace ya en 1 no cuenta en increase()
// de Prometheus, porque no tiene una muestra anterior: el panel no vería el primer acierto o fallo.
function initSeries(counter, labelName, values, fixed = {}) {
  values.forEach((value) => counter.inc({ ...fixed, [labelName]: value }, 0));
}

// Sigue el estado de un breaker de opossum. Lo llama cada cliente al crear su breaker.
function trackBreaker(dependencia, breaker) {
  breakerState.set({ dependencia }, BREAKER_STATES.close);
  Object.entries(BREAKER_STATES).forEach(([event, value]) => breaker.on(event, () => breakerState.set({ dependencia }, value)));
}

module.exports = { register, metrics, initSeries, trackBreaker };
