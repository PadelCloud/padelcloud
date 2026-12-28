// Llamadas a otros servicios (comunicacion.md §7): timeout, circuit breaker y reintentos solo
// en GET. Los 4xx son respuestas normales del servicio: ni abren el circuito ni se reintentan.
const CircuitBreaker = require('opossum');

const DEFAULTS = {
  timeoutMs: 3000,
  esperasMs: [200, 400],
  breaker: { errorThresholdPercentage: 50, volumeThreshold: 5, resetTimeout: 30_000, rollingCountTimeout: 10_000 },
};

// El servicio ha contestado con un código que no es 2xx.
class RespuestaError extends Error {
  constructor(nombre, status) {
    super(`${nombre} respondió ${status}`);
    this.name = 'RespuestaError';
    this.status = status;
  }
}

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const TEMPORALES = [408, 429];
const esRespuestaNormal = (err) => err instanceof RespuestaError && err.status < 500 && !TEMPORALES.includes(err.status);
const seReintenta = (err) => !esRespuestaNormal(err) && err.code !== 'EOPENBREAKER';

function createHttpClient({ nombre, baseUrl, headers, ...options }) {
  const opts = { ...DEFAULTS, ...options };

  async function enviar(method, ruta) {
    const res = await fetch(`${baseUrl}${ruta}`, { method, headers, signal: AbortSignal.timeout(opts.timeoutMs) });
    if (!res.ok) throw new RespuestaError(nombre, res.status);
    return res.json();
  }

  const breaker = new CircuitBreaker(enviar, { ...opts.breaker, timeout: false, errorFilter: esRespuestaNormal });

  async function pedir(method, ruta) {
    const esperas = method === 'GET' ? opts.esperasMs : [];
    for (let intento = 0; ; intento++) {
      try {
        return await breaker.fire(method, ruta);
      } catch (err) {
        if (!seReintenta(err) || intento >= esperas.length) throw err;
        await esperar(esperas[intento]);
      }
    }
  }

  return { get: (ruta) => pedir('GET', ruta), post: (ruta) => pedir('POST', ruta), breaker };
}

module.exports = { createHttpClient, RespuestaError };
