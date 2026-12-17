const { cachedListado, cachedPlan, invalidateClubesCache } = require('../../src/cache/clubes');

const LISTADO_TTL_MS = 30_000;
const PLAN_TTL_MS = 60_000;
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

  test('el listado caduca a los 30 s y el plan a los 60 s', async () => {
    const listado = jest.fn().mockResolvedValue({});
    const plan = jest.fn().mockResolvedValue({ plan: 'pro', destacado: false });
    await cachedListado('q=a', listado, siempre);
    await cachedPlan('club', plan, siempre);

    now.mockReturnValue(LISTADO_TTL_MS);
    await cachedListado('q=a', listado, siempre);
    await cachedPlan('club', plan, siempre);
    now.mockReturnValue(PLAN_TTL_MS);
    await cachedPlan('club', plan, siempre);

    expect(listado).toHaveBeenCalledTimes(2);
    expect(plan).toHaveBeenCalledTimes(2);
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
