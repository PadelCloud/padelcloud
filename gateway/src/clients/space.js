const CircuitBreaker = require('opossum');
const config = require('../config');

const LIMIT = 'padelcloud-peticionesMinuto';
const DEFAULTS = {
  timeoutMs: 3000,
  cacheMs: 60_000,
  breaker: { errorThresholdPercentage: 50, volumeThreshold: 5, resetTimeout: 30_000 },
};

class SpaceError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'SpaceError';
    this.status = status;
  }
}

// El token llega de SPACE por la red interna: basta con leer el payload (infra/pricing §3.2).
const decodePayload = (token) => JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString());

function createSpaceClient({ url, apiKey, fetch = globalThis.fetch, ...options }) {
  const opts = { ...DEFAULTS, ...options, breaker: { ...DEFAULTS.breaker, ...options.breaker } };

  async function fetchLimit(clubId) {
    const res = await fetch(`${url}/api/v1/features/${encodeURIComponent(clubId)}/pricing-token`, {
      method: 'POST',
      headers: { 'x-api-key': apiKey },
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
    if (!res.ok) throw new SpaceError(`SPACE respondió ${res.status}`, res.status);
    const { pricingToken } = await res.json();
    const limit = decodePayload(pricingToken).pricingContext?.usageLimits?.[LIMIT];
    if (!Number.isInteger(limit) || limit <= 0) throw new SpaceError(`El pricing token no trae ${LIMIT}`);
    return limit;
  }

  // Un 4xx (sin contrato, API key mala) es un fallo de configuración, no de disponibilidad: no abre el circuito.
  const breaker = new CircuitBreaker(fetchLimit, {
    ...opts.breaker,
    timeout: false,
    errorFilter: (err) => err.status >= 400 && err.status < 500,
  });
  breaker.on('open', () => console.warn('[space] circuito abierto'));
  breaker.on('close', () => console.log('[space] circuito cerrado'));

  // shortcut: caché en memoria de cada réplica (un club cambia de plan y se nota en ≤ 60 s); con varias réplicas, cada una pregunta por su lado.
  const cache = new Map();

  function peticionesMinuto(clubId) {
    const hit = cache.get(clubId);
    if (hit && hit.expires > Date.now()) return hit.value;
    const value = breaker.fire(clubId);
    cache.set(clubId, { value, expires: Date.now() + opts.cacheMs });
    value.catch(() => cache.delete(clubId));
    return value;
  }

  return { peticionesMinuto, breaker, enabled: Boolean(url) };
}

module.exports = { createSpaceClient, SpaceError, space: createSpaceClient(config.space) };
