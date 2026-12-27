const { cachedListado, cachedPlan, invalidateClubesCache } = require('../../src/cache/clubes');
const { metricValue } = require('../helpers/metrics');

// El listado guarda los planes de sus clubes: entre las dos cachés, un plan sale como mucho 60 s
// después de leerlo de SPACE, el máximo de infra/pricing/README.md §3.2.
const LISTADO_TTL_MS = 30_000;
const PLAN_TTL_MS = 30_000;
const MAX_PLAN_MS = 60_000;
const siempre = () => true;

let now;
beforeEach(() => {
  now = jest.spyOn(Date, 'now').mockReturnValue(0);
});
afterEach(() => {
  invalidateClubesCache();
  jest.restoreAllMocks();
});

// Promesa que se resuelve desde el test, para invalidar mientras se calcula.
function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('caché del listado de clubes', () => {
  test('la segunda petición igual no vuelve a calcular el listado', async () => {
    const compute = jest.fn().mockResolvedValue({ clubes: ['a'], total: 1 });

    await cachedListado('q=a', compute, siempre);
    const segundo = await cachedListado('q=a', compute, siempre);

    expect(segundo).toEqual({ clubes: ['a'], total: 1 });
    expect(compute).toHaveBeenCalledTimes(1);
  });

  test('cada consulta distinta tiene su entrada', async () => {
    const compute = jest.fn().mockResolvedValue({});

    await cachedListado('q=a', compute, siempre);
    await cachedListado('q=b', compute, siempre);
    await cachedListado('q=a', compute, siempre);
    await cachedListado('q=b', compute, siempre);

    expect(compute).toHaveBeenCalledTimes(2);
  });

  test('el listado y el plan caducan a los 30 s, y entre los dos no pasan de 60 s', async () => {
    const listado = jest.fn().mockResolvedValue({});
    const plan = jest.fn().mockResolvedValue({ plan: 'pro', destacado: false });
    await cachedListado('q=a', listado, siempre);
    await cachedPlan('club', plan, siempre);

    now.mockReturnValue(PLAN_TTL_MS - 1);
    await cachedListado('q=a', listado, siempre);
    await cachedPlan('club', plan, siempre);
    now.mockReturnValue(PLAN_TTL_MS);
    await cachedListado('q=a', listado, siempre);
    await cachedPlan('club', plan, siempre);

    expect(listado).toHaveBeenCalledTimes(2);
    expect(plan).toHaveBeenCalledTimes(2);
    expect(LISTADO_TTL_MS + PLAN_TTL_MS).toBeLessThanOrEqual(MAX_PLAN_MS);
  });

  test('dos peticiones a la vez de la misma clave comparten un solo cálculo', async () => {
    const { promise, resolve } = deferred();
    const compute = jest.fn(() => promise);

    const primera = cachedPlan('club', compute, siempre);
    const segunda = cachedPlan('club', compute, siempre);
    resolve({ plan: 'pro' });

    expect(await Promise.all([primera, segunda])).toEqual([{ plan: 'pro' }, { plan: 'pro' }]);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  test('una petición que llega después de invalidar no se une al cálculo de antes', async () => {
    const { promise, resolve } = deferred();
    const viejo = cachedListado('q=a', () => promise, siempre);
    invalidateClubesCache();

    const compute = jest.fn().mockResolvedValue({ version: 'nueva' });
    const nuevo = await cachedListado('q=a', compute, siempre);
    resolve({ version: 'vieja' });

    expect(nuevo).toEqual({ version: 'nueva' });
    expect(await viejo).toEqual({ version: 'vieja' });
    expect(compute).toHaveBeenCalledTimes(1);
  });

  test('si el cálculo compartido falla, el error llega a todas y el siguiente vuelve a calcular', async () => {
    const compute = jest.fn().mockRejectedValueOnce(new Error('SPACE caído')).mockResolvedValue({ plan: 'pro' });

    const intentos = [cachedPlan('club', compute, siempre), cachedPlan('club', compute, siempre)];

    await expect(intentos[0]).rejects.toThrow('SPACE caído');
    await expect(intentos[1]).rejects.toThrow('SPACE caído');
    expect(await cachedPlan('club', compute, siempre)).toEqual({ plan: 'pro' });
    expect(compute).toHaveBeenCalledTimes(2);
  });

  test('no guarda un resultado incompleto (SPACE no respondió)', async () => {
    const compute = jest.fn().mockResolvedValueOnce({ plan: null }).mockResolvedValue({ plan: 'pro' });
    const completo = ({ plan }) => plan !== null;

    const primero = await cachedPlan('club', compute, completo);
    const segundo = await cachedPlan('club', compute, completo);
    const tercero = await cachedPlan('club', compute, completo);

    expect(primero).toEqual({ plan: null });
    expect([segundo, tercero]).toEqual([{ plan: 'pro' }, { plan: 'pro' }]);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  test('invalidateClubesCache vacía los listados y los planes', async () => {
    const listado = jest.fn().mockResolvedValue({});
    const plan = jest.fn().mockResolvedValue({});
    await cachedListado('q=a', listado, siempre);
    await cachedPlan('club', plan, siempre);
    await cachedListado('q=a', listado, siempre);
    await cachedPlan('club', plan, siempre);
    expect(listado).toHaveBeenCalledTimes(1);
    expect(plan).toHaveBeenCalledTimes(1);

    invalidateClubesCache();
    await cachedListado('q=a', listado, siempre);
    await cachedPlan('club', plan, siempre);

    expect(listado).toHaveBeenCalledTimes(2);
    expect(plan).toHaveBeenCalledTimes(2);
  });

  test('si se invalida mientras se calcula, devuelve el resultado pero no lo guarda', async () => {
    const { promise, resolve } = deferred();
    const viejo = cachedListado('q=a', () => promise, siempre);

    invalidateClubesCache();
    resolve({ version: 'vieja' });
    expect(await viejo).toEqual({ version: 'vieja' });

    const compute = jest.fn().mockResolvedValue({ version: 'nueva' });
    expect(await cachedListado('q=a', compute, siempre)).toEqual({ version: 'nueva' });
    expect(await cachedListado('q=a', compute, siempre)).toEqual({ version: 'nueva' });
    expect(compute).toHaveBeenCalledTimes(1);
  });

  test('si el cálculo falla, el error sube y no se guarda nada', async () => {
    const compute = jest.fn().mockRejectedValueOnce(new Error('Mongo caído')).mockResolvedValue({ ok: true });

    await expect(cachedListado('q=a', compute, siempre)).rejects.toThrow('Mongo caído');
    expect(await cachedListado('q=a', compute, siempre)).toEqual({ ok: true });
    expect(await cachedListado('q=a', compute, siempre)).toEqual({ ok: true });
    expect(compute).toHaveBeenCalledTimes(2);
  });
});

// A8: aciertos y fallos para el panel de Grafana, con la misma métrica que la caché del geocoding.
describe('métricas de la caché del listado', () => {
  const consultas = (cache, resultado) => metricValue('cache_consultas_total', { cache, resultado });

  async function delta(cache, action) {
    const before = { acierto: await consultas(cache, 'acierto'), fallo: await consultas(cache, 'fallo') };
    await action();
    return { acierto: (await consultas(cache, 'acierto')) - before.acierto, fallo: (await consultas(cache, 'fallo')) - before.fallo };
  }

  test('cuenta un fallo al calcular un listado y un acierto al servirlo de la caché', async () => {
    const compute = jest.fn().mockResolvedValue({ clubes: [], total: 0 });

    const cambio = await delta('listado', async () => {
      await cachedListado('q=metricas', compute, siempre);
      await cachedListado('q=metricas', compute, siempre);
    });

    expect(cambio).toEqual({ acierto: 1, fallo: 1 });
  });

  test('una petición que se une a un cálculo en curso cuenta como acierto: no calcula otra vez', async () => {
    const { promise, resolve } = deferred();

    const cambio = await delta('planes', async () => {
      const primera = cachedPlan('club-metricas', () => promise, siempre);
      const segunda = cachedPlan('club-metricas', () => promise, siempre);
      resolve({ plan: 'pro', destacado: false });
      await Promise.all([primera, segunda]);
    });

    expect(cambio).toEqual({ acierto: 1, fallo: 1 });
  });
});
