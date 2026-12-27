// Dirección → coordenadas con Nominatim (OpenStreetMap), A5 (#22). La política de uso del servicio
// público (https://operations.osmfoundation.org/policies/nominatim/) pide como mucho 1 petición/s,
// un User-Agent que identifique la aplicación y cachear los resultados. Ficha: docs/clubes/APIS-EXTERNAS.md.
const Bottleneck = require('bottleneck');
const CircuitBreaker = require('opossum');
const AppError = require('../errors/AppError');
const { validationError } = require('../errors/common');
const { getConfig } = require('../config');
const TtlCache = require('../cache/ttlCache');
const { metrics, initSeries, trackBreaker } = require('../metrics');

// Una búsqueda tarda como mucho el intervalo del rate limit más este timeout (1 s + 1,5 s con los
// valores por defecto): cabe en los 3 s que espera el gateway antes de cortar la petición.
const TIMEOUT_MS = 1500;
const USER_AGENT = 'PadelCloud-clubes (+https://github.com/PadelCloud/padelcloud)';
const DAY_MS = 24 * 60 * 60 * 1000;
const FOUND_TTL_MS = 30 * DAY_MS; // una dirección no cambia de sitio
const NOT_FOUND_TTL_MS = DAY_MS; // Nominatim puede bloquear a quien repite la misma consulta fallida
const MAX_ENTRIES = 5000;
const DEPENDENCY = 'geocoding';

const cache = new TtlCache({ maxEntries: MAX_ENTRIES });

// Nominatim ha contestado, pero con un código que no es 2xx o con un cuerpo que no esperamos.
class GeocodingResponseError extends Error {
  constructor(status, body) {
    super(`Nominatim respondió ${status}`);
    this.status = status;
    this.body = body;
  }
}

// Caído es no responder, pasar del timeout, un 429 o un 5xx. Otro 4xx o una respuesta rara es un
// fallo nuestro (URL mal puesta, nos han bloqueado): no abre el breaker, porque reintentar no lo arregla.
const isDown = (err) => !(err instanceof GeocodingResponseError) || err.status === 429 || err.status >= 500;

// Se normaliza para que «Calle  Betis 41» y «calle betis 41» compartan entrada en la caché.
const normalize = (direccion) => direccion.trim().toLowerCase().replace(/\s+/g, ' ');

function searchUrl(direccion) {
  const params = new URLSearchParams({ q: direccion, format: 'jsonv2', limit: '1', countrycodes: 'es' });
  return `${getConfig().geocoding.url.replace(/\/+$/, '')}/search?${params}`;
}

// Nominatim devuelve una lista, vacía si no encuentra nada, con lat y lon como texto.
function toCoordinates(status, text) {
  let results;
  try {
    results = JSON.parse(text);
  } catch {
    throw new GeocodingResponseError(status, text);
  }
  if (!Array.isArray(results)) throw new GeocodingResponseError(status, text);
  if (!results.length) return null;
  const coordinates = { lat: Number(results[0].lat), lng: Number(results[0].lon) };
  if (!Number.isFinite(coordinates.lat) || !Number.isFinite(coordinates.lng)) throw new GeocodingResponseError(status, text);
  return coordinates;
}

async function callNominatim(direccion) {
  const res = await fetch(searchUrl(direccion), {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) throw new GeocodingResponseError(res.status, text);
  return toCoordinates(res.status, text);
}

// Mide solo la llamada a Nominatim, sin la espera del rate limit.
async function search(direccion) {
  const stopTimer = metrics.dependencyDuration.startTimer({ dependencia: DEPENDENCY });
  try {
    return await callNominatim(direccion);
  } finally {
    stopTimer();
  }
}

// El intervalo sale de la configuración, que se lee en la primera petición y no al cargar el módulo.
// No hace falta limitar la cola: lookup ya descarta la búsqueda que llega con otra en curso.
let limiter;
function getLimiter() {
  limiter ??= new Bottleneck({
    maxConcurrent: 1,
    minTime: getConfig().geocoding.minIntervalMs,
  });
  return limiter;
}

// El rate limit va dentro del breaker: con el breaker abierto, la petición se rechaza sin gastar turno.
const breaker = new CircuitBreaker((direccion) => getLimiter().schedule(() => search(direccion)), {
  timeout: false, // el timeout lo pone AbortSignal, que además cancela la petición y no cuenta la espera del intervalo
  rollingCountTimeout: 10_000,
  volumeThreshold: 5,
  errorThresholdPercentage: 50,
  resetTimeout: 30_000,
  errorFilter: (err) => !isDown(err),
});
breaker.on('open', () => console.error('Geocoding: circuit breaker abierto, no se llama a Nominatim durante 30 s'));
breaker.on('close', () => console.info('Geocoding: circuit breaker cerrado, Nominatim vuelve a responder'));
trackBreaker(DEPENDENCY, breaker);
const isOpenBreaker = (err) => err.code === 'EOPENBREAKER';

const countCall = (resultado) => metrics.dependencyCalls.inc({ dependencia: DEPENDENCY, resultado });
initSeries(metrics.dependencyCalls, 'resultado', ['encontrada', 'no_encontrada', 'caida', 'rechazada', 'descartada', 'error'], {
  dependencia: DEPENDENCY,
});
initSeries(metrics.cacheLookups, 'resultado', ['acierto', 'fallo'], { cache: DEPENDENCY });

function failureResult(err) {
  if (isOpenBreaker(err)) return 'rechazada';
  return isDown(err) ? 'caida' : 'error';
}

const unavailable = (message) =>
  new AppError(503, 'SERVICE_UNAVAILABLE', message, [{ field: 'dependency', message: 'geocoding' }]);

// opossum cuenta como acierto un error que pasa errorFilter: si la búsqueda descartada llegara al
// breaker, rebajaría el porcentaje de fallos y retrasaría su apertura. Por eso se descarta antes.
let inFlight = 0;

function busy(requestId) {
  console.error(`[${requestId ?? '-'}] Geocoding: ya hay una búsqueda en curso, se descarta la petición`);
  return unavailable('Hay demasiadas búsquedas de direcciones a la vez, inténtalo en unos segundos');
}

const notFound = () =>
  validationError([{ field: 'direccion', message: 'No se encuentra la dirección: revisa la calle, el número y la ciudad' }]);

function toAppError(err, requestId) {
  const tag = `[${requestId ?? '-'}] Geocoding`;
  if (isDown(err)) {
    if (!isOpenBreaker(err)) console.error(`${tag}: Nominatim no disponible: ${err.message}`);
    return unavailable('El servicio de búsqueda de direcciones no responde, inténtalo más tarde');
  }
  console.error(`${tag}: respuesta inesperada de Nominatim → ${err.status} ${err.body}`);
  return new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
}

async function lookup(direccion, requestId) {
  if (inFlight > 0) {
    countCall('descartada');
    throw busy(requestId);
  }
  inFlight += 1;
  try {
    const coordinates = await breaker.fire(direccion);
    countCall(coordinates ? 'encontrada' : 'no_encontrada');
    return coordinates;
  } catch (err) {
    countCall(failureResult(err));
    throw toAppError(err, requestId);
  } finally {
    inFlight -= 1;
  }
}

// Devuelve { lat, lng }. Dirección que no existe → 400 en `direccion`; Nominatim caído, breaker
// abierto u otra búsqueda en curso → 503; cualquier otro fallo → 500 con el detalle en el log.
async function geocode(direccion, { requestId } = {}) {
  const key = normalize(direccion);
  let coordinates = cache.get(key);
  metrics.cacheLookups.inc({ cache: DEPENDENCY, resultado: coordinates === undefined ? 'fallo' : 'acierto' });
  if (coordinates === undefined) {
    coordinates = await lookup(direccion, requestId);
    cache.set(key, coordinates, coordinates ? FOUND_TTL_MS : NOT_FOUND_TTL_MS);
  }
  if (!coordinates) throw notFound();
  return { ...coordinates };
}

module.exports = { geocode };
