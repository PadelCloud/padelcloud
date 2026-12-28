// Cliente de OpenWeather: previsión cada 3 horas de una ubicación, con caché, rate limit y
// circuit breaker. Ficha de la API y límites: docs/reservas/APIS-EXTERNAS.md.
const Bottleneck = require('bottleneck');
const CircuitBreaker = require('opossum');
const client = require('prom-client');
const config = require('../config');
const { register } = require('../middlewares/metrics');

const DEFAULTS = {
  timeoutMs: 5000,
  minIntervalMs: 1100, // el plan gratuito permite 60 peticiones por minuto
  cacheTtlMs: 30 * 60 * 1000, // OpenWeather pide no repetir una ubicación antes de 10 minutos
  breaker: { errorThresholdPercentage: 50, volumeThreshold: 5, resetTimeout: 30_000, rollingCountTimeout: 60_000 },
};
// 12 tramos de 3 h = 36 h: cubre las próximas 24 h más lo que dure la reserva.
const TRAMOS = 12;

// Único error que sale de este cliente. `permanent`: fallo nuestro (p. ej. clave no válida),
// que no se arregla esperando y por eso no abre el circuito.
class OpenWeatherError extends Error {
  constructor(message, { permanent = false, resultado = 'error' } = {}) {
    super(message);
    this.name = 'OpenWeatherError';
    this.permanent = permanent;
    this.resultado = resultado;
  }
}

const consultasTotal = new client.Counter({
  name: 'openweather_consultas_total',
  help: 'Consultas de previsión por resultado (ok, cache, desactivado, circuito_abierto, error)',
  labelNames: ['resultado'],
  registers: [register],
});
new client.Gauge({
  name: 'openweather_circuito_estado',
  help: 'Circuit breaker de OpenWeather: 0 cerrado, 1 semiabierto, 2 abierto',
  registers: [register],
  collect() {
    const { breaker } = module.exports.openWeather;
    this.set(breaker.opened ? 2 : breaker.halfOpen ? 1 : 0);
  },
});

// Respuesta de OpenWeather → [{ hora: Date, probabilidad: 0..1 }].
function toTramos(body) {
  const valida = Array.isArray(body?.list) && body.list.every((t) => Number.isFinite(t?.dt) && Number.isFinite(t?.pop));
  if (!valida) throw new OpenWeatherError('Respuesta inesperada de OpenWeather');
  return body.list.map(({ dt, pop }) => ({ hora: new Date(dt * 1000), probabilidad: pop }));
}

function toOpenWeatherError(err) {
  if (err instanceof OpenWeatherError) return err;
  if (err.code === 'EOPENBREAKER') {
    return new OpenWeatherError('OpenWeather no está disponible (circuito abierto)', { resultado: 'circuito_abierto' });
  }
  if (err.name === 'TimeoutError') return new OpenWeatherError('OpenWeather no respondió a tiempo');
  return new OpenWeatherError('No se pudo leer la respuesta de OpenWeather');
}

function createOpenWeatherClient({ apiKey, url, fetch = globalThis.fetch, ...options }) {
  const opts = { ...DEFAULTS, ...options, breaker: { ...DEFAULTS.breaker, ...options.breaker } };
  const limiter = new Bottleneck({ maxConcurrent: 1, minTime: opts.minIntervalMs });
  const cache = new Map(); // "lat,lon" → { caduca, prevision: Promise }

  // La clave va en la URL (así lo pide la API): la URL no se escribe nunca en logs ni errores.
  async function pedir({ lat, lon }) {
    const params = new URLSearchParams({ lat, lon, cnt: TRAMOS, appid: apiKey });
    const res = await fetch(`${url}/data/2.5/forecast?${params}`, { signal: AbortSignal.timeout(opts.timeoutMs) });
    if (!res.ok) {
      const permanent = res.status >= 400 && res.status < 500 && res.status !== 429;
      throw new OpenWeatherError(`OpenWeather respondió ${res.status}`, { permanent });
    }
    return toTramos(await res.json());
  }

  // El rate limit va dentro del breaker: con el circuito abierto no se gasta turno. El timeout
  // lo pone AbortSignal, que no cuenta la espera en la cola.
  const breaker = new CircuitBreaker((lugar) => limiter.schedule(() => pedir(lugar)), {
    ...opts.breaker,
    timeout: false,
    errorFilter: (err) => err.permanent === true,
  });
  breaker.on('open', () => console.error('OpenWeather: circuito abierto'));
  breaker.on('close', () => console.info('OpenWeather: circuito cerrado'));

  async function consultar(lugar) {
    try {
      const tramos = await breaker.fire(lugar);
      consultasTotal.inc({ resultado: 'ok' });
      return tramos;
    } catch (err) {
      const error = toOpenWeatherError(err);
      consultasTotal.inc({ resultado: error.resultado });
      throw error;
    }
  }

  function limpiarCaducadas(ahora) {
    for (const [clave, { caduca }] of cache) if (caduca <= ahora) cache.delete(clave);
  }

  // Se guarda la promesa, no el resultado: las pistas de un mismo club consultadas a la vez
  // comparten una sola petición. Un fallo no se queda en la caché.
  function conCache(lugar) {
    const ahora = Date.now();
    limpiarCaducadas(ahora);
    const clave = `${lugar.lat},${lugar.lon}`;
    const guardada = cache.get(clave);
    if (guardada) {
      consultasTotal.inc({ resultado: 'cache' });
      return guardada.prevision;
    }
    const prevision = consultar(lugar);
    cache.set(clave, { caduca: ahora + opts.cacheTtlMs, prevision });
    prevision.catch(() => cache.delete(clave));
    return prevision;
  }

  // geo { lat, lng } → [{ hora, probabilidad }]. Lanza OpenWeatherError si no hay previsión.
  // Dos decimales (alrededor de 1 km) bastan para el tiempo y aprovechan mejor la caché.
  async function prevision({ lat, lng }) {
    if (!apiKey) {
      consultasTotal.inc({ resultado: 'desactivado' });
      throw new OpenWeatherError('Falta OPENWEATHER_API_KEY', { permanent: true });
    }
    return conCache({ lat: lat.toFixed(2), lon: lng.toFixed(2) });
  }

  return { prevision, breaker };
}

module.exports = { createOpenWeatherClient, OpenWeatherError, openWeather: createOpenWeatherClient(config.openWeather) };
