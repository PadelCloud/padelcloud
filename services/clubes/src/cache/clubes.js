// Caché del listado de clubes (A6), en memoria como la del geocoding (ttlCache).
// - Listados: la respuesta de cada consulta (cerca, q, limit, offset), 30 s.
// - Planes: { plan, destacado } de cada club según SPACE, 30 s. Un listado guarda los planes de sus
//   clubes, así que entre las dos un plan sale como mucho 60 s después de leerlo de SPACE, el máximo
//   de infra/pricing/README.md §3.2.
// Las peticiones que llegan mientras se calcula una clave esperan ese mismo cálculo.
// invalidateClubesCache() vacía las dos: la llaman el alta, la edición y la baja de un club, y la deben
// llamar los cambios de pistas, fotos y suscripción, que también cambian lo que sale en el listado.
const TtlCache = require('./ttlCache');
const { metrics, initSeries } = require('../metrics');

const store = (name, maxEntries, ttlMs) => ({ name, values: new TtlCache({ maxEntries }), pending: new Map(), ttlMs });

const listados = store('listado', 500, 30_000);
const planes = store('planes', 5000, 30_000);
[listados, planes].forEach(({ name }) => initSeries(metrics.cacheLookups, 'resultado', ['acierto', 'fallo'], { cache: name }));

// Sube con cada invalidación: un cálculo que empezó antes no se guarda, porque puede traer datos viejos.
let generation = 0;

async function computeAndStore(cache, key, compute, isComplete) {
  const startedAt = generation;
  try {
    const value = await compute();
    if (startedAt === generation && isComplete(value)) cache.values.set(key, value, cache.ttlMs);
    return value;
  } finally {
    // Tras una invalidación, la entrada en curso ya es la de un cálculo nuevo: no se toca.
    if (startedAt === generation) cache.pending.delete(key);
  }
}

// Unirse a un cálculo en curso cuenta como acierto: no se vuelve a calcular.
const countLookup = (cache, hit) => metrics.cacheLookups.inc({ cache: cache.name, resultado: hit ? 'acierto' : 'fallo' });

// isComplete(value) dice si se puede guardar (p. ej., no si SPACE no respondió).
function remember(cache, key, compute, isComplete) {
  const cached = cache.values.get(key);
  const hit = cached !== undefined || cache.pending.has(key);
  countLookup(cache, hit);
  if (cached !== undefined) return Promise.resolve(cached);
  if (!hit) cache.pending.set(key, computeAndStore(cache, key, compute, isComplete));
  return cache.pending.get(key);
}

const cachedListado = (key, compute, isComplete) => remember(listados, key, compute, isComplete);
const cachedPlan = (clubId, compute, isComplete) => remember(planes, clubId, compute, isComplete);

function invalidateClubesCache() {
  generation += 1;
  for (const cache of [listados, planes]) {
    cache.values.clear();
    cache.pending.clear();
  }
}

module.exports = { cachedListado, cachedPlan, invalidateClubesCache };
