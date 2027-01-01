const CircuitBreaker = require('opossum');
const config = require('../config');
const { AppError, noDisponible } = require('../errors');

/** Cliente de SPACE para aplicar el plan del club (infra/pricing/README.md §3.1), con las reglas de comunicacion.md §7. */
const TIMEOUT_MS = 3000;
const BREAKER = { errorThresholdPercentage: 50, rollingCountTimeout: 10000, volumeThreshold: 5, resetTimeout: 30000 };
// 408 y 429 son fallos temporales de SPACE (timeout o saturado), no una petición mal hecha.
const TEMPORALES = new Set([408, 429]);

/** Respuesta 4xx de SPACE: ha contestado, así que no cuenta como caída para el circuit breaker. */
const esRechazo = (err) => err.status < 500 && !TEMPORALES.has(err.status);

/** Evalúa una funcionalidad: sin cuerpo, SPACE no consume nada. */
async function evaluar(clubId, funcionalidad, requestId) {
  const res = await fetch(`${config.space.url}/api/v1/features/${clubId}/padelcloud-${funcionalidad}`, {
    method: 'POST',
    headers: { 'x-api-key': config.space.apiKey, 'X-Request-Id': requestId },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
}

// El timeout lo pone fetch. En la Lambda, el estado del breaker dura lo que vive cada contenedor.
const circuit = new CircuitBreaker(evaluar, { ...BREAKER, name: 'space', timeout: false, errorFilter: esRechazo });

/** API key mal puesta o nombre que SPACE no conoce: es un fallo nuestro, no del usuario → 500. */
function falloDeIntegracion(motivo, requestId) {
  console.error(`[${requestId}] space: fallo de integración, ${motivo}`);
  return new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
}

/**
 * Si el plan del club incluye la `funcionalidad` → `{ contrato, incluida }`. `contrato: false` si SPACE no conoce el
 * club (404). SPACE caído, lento o con el breaker abierto → 503.
 */
async function consultarFuncionalidad(clubId, funcionalidad, requestId) {
  let evaluacion;
  try {
    evaluacion = await circuit.fire(clubId, funcionalidad, requestId);
  } catch (err) {
    if (err.status === 404) return { contrato: false, incluida: false };
    if (esRechazo(err)) throw falloDeIntegracion(err.message, requestId);
    throw noDisponible('space', 'No se ha podido comprobar el plan del club, inténtalo más tarde', err);
  }
  if (evaluacion.error) throw falloDeIntegracion(evaluacion.error.code, requestId);
  return { contrato: true, incluida: evaluacion.eval === true };
}

module.exports = { consultarFuncionalidad, circuit };
