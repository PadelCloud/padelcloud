const CircuitBreaker = require('opossum');
const promClient = require('prom-client');
const AppError = require('../errors/AppError');
const { register } = require('../middlewares/metrics');

/** Reglas comunes de las llamadas entre servicios (comunicacion.md §7). */
const DEFAULTS = {
  timeout: 3000,
  retryDelays: [200, 400],
  breaker: { errorThresholdPercentage: 50, rollingCountTimeout: 10000, volumeThreshold: 5, resetTimeout: 30000 },
  // Errores con sentido para el usuario: se devuelven tal cual (código por defecto si no viene `error`).
  userErrors: { 400: 'VALIDATION_ERROR', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT' },
};
const IDEMPOTENT = new Set(['GET', 'PUT', 'DELETE']);
// 408 y 429 son fallos temporales del servicio llamado (timeout o saturado), no del usuario.
const TEMPORARY = new Set([408, 429]);

/** Respuesta no 2xx del servicio llamado. */
class UpstreamError extends Error {
  constructor(status, body) {
    super(`HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

const isClientError = (err) => err instanceof UpstreamError && err.status < 500 && !TEMPORARY.has(err.status);
const isTransient = (err) => !isClientError(err) && err.code !== 'EOPENBREAKER';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Métricas por dependencia, con los mismos nombres que Clubes para el panel general (docs/partidos «Métricas»).
const RESULTADOS = ['ok', 'error_cliente', 'caida', 'rechazada'];
const llamadas = new promClient.Counter({
  name: 'dependencia_llamadas_total',
  help: 'Llamadas a otros servicios (reservas, ranking, space) por resultado: ok, error_cliente (4xx), caida, rechazada (breaker abierto)',
  labelNames: ['dependencia', 'resultado'],
  registers: [register],
});
// Hasta 5 s: el timeout de Ranking (arranque en frío de la Lambda).
const duracion = new promClient.Histogram({
  name: 'dependencia_duracion_segundos',
  help: 'Duración de cada intento HTTP a otros servicios en segundos',
  labelNames: ['dependencia'],
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5],
  registers: [register],
});
const circuito = new promClient.Gauge({
  name: 'circuito_estado',
  help: 'Circuit breaker de cada dependencia: 0 cerrado, 1 semiabierto, 2 abierto',
  labelNames: ['dependencia'],
  registers: [register],
});
const ESTADOS_CIRCUITO = { close: 0, halfOpen: 1, open: 2 };

/** Series a 0 desde el arranque (si nacen en 1, `increase()` no ve la primera) y el estado del breaker al día. */
function medir(dependencia, breaker) {
  RESULTADOS.forEach((resultado) => llamadas.inc({ dependencia, resultado }, 0));
  circuito.set({ dependencia }, ESTADOS_CIRCUITO.close);
  Object.entries(ESTADOS_CIRCUITO).forEach(([evento, valor]) => breaker.on(evento, () => circuito.set({ dependencia }, valor)));
}

/** Cómo ha acabado una llamada que falla, ya sin reintentos. */
function resultadoDe(err) {
  if (err.code === 'EOPENBREAKER') return 'rechazada';
  return isClientError(err) ? 'error_cliente' : 'caida';
}

/** Por qué no se ha podido hablar con el servicio, para el log. */
function cause(err) {
  if (err.code === 'EOPENBREAKER') return 'circuit breaker abierto';
  if (err.name === 'TimeoutError') return 'timeout';
  if (err instanceof UpstreamError) return err.message;
  return err.cause?.code || err.message;
}

/** Traduce el fallo del servicio llamado a la respuesta del que llama (comunicacion.md §7, tabla de errores). */
function toAppError(err, { name, userErrors, requestId }) {
  const prefix = `[${requestId ?? '-'}] ${name}`;
  if (isClientError(err) && userErrors[err.status]) {
    const { error, message, details } = err.body || {};
    return new AppError(err.status, error || userErrors[err.status], message || `Error de ${name}`, details);
  }
  if (isClientError(err)) {
    console.error(`${prefix}: fallo de integración, HTTP ${err.status}`, err.body);
    // El código original queda para quien llama (p. ej. el 404 de un revert de SPACE), nunca para el usuario.
    return Object.assign(new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor'), { upstreamStatus: err.status });
  }
  console.error(`${prefix} no disponible: ${cause(err)}`);
  return new AppError(503, 'SERVICE_UNAVAILABLE', `El servicio de ${name} no está disponible, inténtalo más tarde`, [
    { field: 'dependency', message: name },
  ]);
}

/** Cuerpo JSON de la respuesta. Un 2xx que no es JSON cuenta como fallo del servicio. */
async function parseBody(res) {
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch (err) {
    if (res.ok) throw new Error('La respuesta no es JSON', { cause: err });
    return undefined;
  }
}

/** Cabeceras que se reenvían en cada llamada: el JWT del usuario y el X-Request-Id. */
function forwardedHeaders({ authorization, requestId } = {}) {
  return {
    ...(authorization && { Authorization: authorization }),
    ...(requestId && { 'X-Request-Id': requestId }),
  };
}

/**
 * Cliente HTTP con timeout, circuit breaker (opossum) y reintentos solo en GET/PUT/DELETE.
 * Los 4xx no cuentan como fallo del breaker: son respuestas normales del servicio.
 */
function createHttpClient({ name, baseUrl, headers = {}, ...options }) {
  const { timeout, retryDelays, breaker, userErrors } = { ...DEFAULTS, ...options };

  async function send(req) {
    const fin = duracion.startTimer({ dependencia: name });
    try {
      return await enviar(req);
    } finally {
      fin();
    }
  }

  async function enviar({ method, path = '', body, ctx, extraHeaders }) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
        ...forwardedHeaders(ctx),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    const data = await parseBody(res);
    if (!res.ok) throw new UpstreamError(res.status, data);
    return data;
  }

  const circuit = new CircuitBreaker(send, { ...breaker, name, timeout: false, errorFilter: isClientError });
  medir(name, circuit);

  async function request(req) {
    const delays = IDEMPOTENT.has(req.method) ? retryDelays : [];
    for (let attempt = 0; ; attempt += 1) {
      try {
        const data = await circuit.fire(req);
        llamadas.inc({ dependencia: name, resultado: 'ok' });
        return data;
      } catch (err) {
        if (!isTransient(err) || attempt >= delays.length) {
          llamadas.inc({ dependencia: name, resultado: resultadoDe(err) });
          throw toAppError(err, { name, userErrors, requestId: req.ctx?.requestId });
        }
        await sleep(delays[attempt]);
      }
    }
  }

  return { request, circuit };
}

/** Contexto de una petición entrante que hay que reenviar en las llamadas. */
const contextFrom = (req) => ({ authorization: req.get('Authorization'), requestId: req.id });

module.exports = { createHttpClient, contextFrom };
