const { createSpaceClient } = require('../../src/clients/space');

const URL = 'http://space.test';
const CLUB = '65a000000000000000000002';

const pricingToken = (usageLimits) => {
  const part = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${part({ alg: 'ES256' })}.${part({ userId: CLUB, pricingContext: { usageLimits } })}.firma`;
};
const ok = (limit) => ({ ok: true, status: 200, json: async () => ({ pricingToken: pricingToken({ 'padelcloud-peticionesMinuto': limit }) }) });
const fail = (status) => ({ ok: false, status, json: async () => ({ error: 'x' }) });

const client = (fetch, options = {}) => createSpaceClient({ url: URL, apiKey: 'org_dev', fetch, ...options });

describe('cliente de SPACE del gateway', () => {
  afterEach(() => jest.restoreAllMocks());

  test('lee peticionesMinuto del pricing token del club', async () => {
    const fetch = jest.fn().mockResolvedValue(ok(300));
    expect(await client(fetch).peticionesMinuto(CLUB)).toBe(300);

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`${URL}/api/v1/features/${CLUB}/pricing-token`);
    expect(init.method).toBe('POST');
    expect(init.headers['x-api-key']).toBe('org_dev');
  });

  test('guarda el límite de cada club en caché y lo vuelve a pedir al caducar', async () => {
    const fetch = jest.fn().mockResolvedValueOnce(ok(60)).mockResolvedValueOnce(ok(1000)).mockResolvedValue(ok(300));
    const space = client(fetch, { cacheMs: 50 });

    expect(await space.peticionesMinuto(CLUB)).toBe(60);
    expect(await space.peticionesMinuto(CLUB)).toBe(60);
    expect(await space.peticionesMinuto('65a000000000000000000003')).toBe(1000);
    expect(fetch).toHaveBeenCalledTimes(2);

    await new Promise((resolve) => setTimeout(resolve, 70));
    expect(await space.peticionesMinuto(CLUB)).toBe(300);
  });

  test('un fallo no se guarda en caché', async () => {
    const fetch = jest.fn().mockResolvedValueOnce(fail(503)).mockResolvedValue(ok(300));
    const space = client(fetch);
    await expect(space.peticionesMinuto(CLUB)).rejects.toThrow('SPACE respondió 503');
    expect(await space.peticionesMinuto(CLUB)).toBe(300);
  });

  test('con 5xx repetidos abre el circuito y deja de llamar a SPACE', async () => {
    const fetch = jest.fn().mockResolvedValue(fail(503));
    const space = client(fetch, { breaker: { volumeThreshold: 2 } });
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(space.peticionesMinuto(CLUB)).rejects.toThrow();
    await expect(space.peticionesMinuto(CLUB)).rejects.toThrow();

    await expect(space.peticionesMinuto(CLUB)).rejects.toMatchObject({ code: 'EOPENBREAKER' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('un 404 (club sin contrato) no abre el circuito', async () => {
    const space = client(jest.fn().mockResolvedValue(fail(404)), { breaker: { volumeThreshold: 2 } });
    for (let i = 0; i < 4; i++) await expect(space.peticionesMinuto(CLUB)).rejects.toMatchObject({ status: 404 });
    expect(space.breaker.opened).toBe(false);
  });

  test('si SPACE no responde a tiempo, corta la petición', async () => {
    const hang = jest.fn((_url, { signal }) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
    await expect(client(hang, { timeoutMs: 20 }).peticionesMinuto(CLUB)).rejects.toThrow();
  });

  test('un pricing token sin peticionesMinuto es un error', async () => {
    const fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ pricingToken: pricingToken({}) }) });
    await expect(client(fetch).peticionesMinuto(CLUB)).rejects.toThrow('padelcloud-peticionesMinuto');
  });
});
