// Métricas HTTP (A8): cuenta y mide cada petición con su método, su ruta y su estado. La ruta va como
// patrón (/api/v1/clubes/:id) y nunca con los ids de la URL: cada valor distinto de una etiqueta es
// una serie nueva en Prometheus. Una petición que entra en un recurso pero no llega a ninguna de sus
// rutas (o que lo sirve un middleware, como Swagger UI) cuenta como `<base>/*`; si no entra en ninguno
// o falla antes del enrutado (un JSON mal formado), como `unmatched`.
const { metrics } = require('../metrics');

const UNMATCHED = 'unmatched';

// Express solo guarda el patrón de la última ruta (req.route.path) y deja en req.baseUrl la URL real
// del router, con los ids. Por eso cada router se monta con el patrón de su base (mountedAt).
function routeLabel(req) {
  const base = req.metricsBase ?? '';
  if (!req.route) return base ? `${base}/*` : UNMATCHED;
  return req.route.path === '/' && base ? base : base + req.route.path;
}

function httpMetrics(req, res, next) {
  const stopTimer = metrics.httpDuration.startTimer();
  res.on('finish', () => {
    const labels = { method: req.method, route: routeLabel(req), status: String(res.statusCode) };
    metrics.httpRequests.inc(labels);
    stopTimer(labels);
  });
  next();
}

// Se pone delante de un router: `pattern` es su ruta completa, con los parámetros sin sustituir.
function mountedAt(pattern) {
  return (req, res, next) => {
    req.metricsBase = pattern;
    next();
  };
}

module.exports = { httpMetrics, mountedAt };
