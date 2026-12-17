// Caché del listado de clubes (A6), en memoria como la del geocoding (ttlCache).
// - Listados: la respuesta de cada consulta (cerca, q, limit, offset), 30 s.
// - Planes: { plan, destacado } de cada club según SPACE, 60 s (el máximo de infra/pricing/README.md §3.2).
// invalidateClubesCache() vacía las dos: la llaman el alta, la edición y la baja de un club, y la deben
// llamar los cambios de pistas, fotos y suscripción, que también cambian lo que sale en el listado.
const TtlCache = require('./ttlCache');

const LISTADO_TTL_MS = 30_000;
const PLAN_TTL_MS = 60_000;

const listados = new TtlCache({ maxEntries: 500 });
const planes = new TtlCache({ maxEntries: 5000 });

// Sube con cada invalidación: un cálculo que empezó antes no se guarda, porque puede traer datos viejos.
let generation = 0;

// isComplete(value) dice si se puede guardar (p. ej., no si SPACE no respondió).
async function remember(cache, key, ttlMs, compute, isComplete) {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const startedAt = generation;
  const value = await compute();
  if (startedAt === generation && isComplete(value)) cache.set(key, value, ttlMs);
  return value;
}

const cachedListado = (key, compute, isComplete) => remember(listados, key, LISTADO_TTL_MS, compute, isComplete);
const cachedPlan = (clubId, compute, isComplete) => remember(planes, clubId, PLAN_TTL_MS, compute, isComplete);

function invalidateClubesCache() {
  generation += 1;
  listados.clear();
  planes.clear();
}

module.exports = { cachedListado, cachedPlan, invalidateClubesCache };
