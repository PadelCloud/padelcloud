const space = require('../../src/clients/space');

// Se espía fetch para comprobar qué se manda a SPACE y cómo se traduce lo que responde (infra/pricing §3.1 y §6).
const CLUB = '65a000000000000000000003';
const responde = (status, body) =>
  jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), { status }));
const evaluacion = (cambios) => ({ eval: true, limit: null, used: null, error: null, ...cambios });
const consultar = () => space.consultarFuncionalidad(CLUB, 'rankingClub', 'req-1');

beforeEach(() => {
  space.circuit.close();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => space.circuit.shutdown());

describe('Cliente de SPACE', () => {
  test.each([true, false])('POST sin cuerpo, con la x-api-key → el `eval` de SPACE (%s)', async (incluida) => {
    responde(200, evaluacion({ eval: incluida }));
    await expect(consultar()).resolves.toEqual({ contrato: true, incluida });
    const [url, opciones] = fetch.mock.calls[0];
    expect(url).toBe(`http://space.test/api/v1/features/${CLUB}/padelcloud-rankingClub`);
    expect(opciones).toMatchObject({ method: 'POST', headers: { 'x-api-key': 'test-space-key', 'X-Request-Id': 'req-1' } });
    expect(opciones.body).toBeUndefined();
  });

  test('404 (club sin contrato) → contrato: false', async () => {
    responde(404, { error: `Contract with userId ${CLUB} not found` });
    await expect(consultar()).resolves.toEqual({ contrato: false, incluida: false });
  });

  test('401 (API key mal puesta) → 500, no es culpa del usuario', async () => {
    responde(401, { error: 'Invalid Organization API Key' });
    await expect(consultar()).rejects.toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
  });

  test('200 con FLAG_NOT_FOUND (nombre mal escrito) → 500', async () => {
    responde(200, evaluacion({ eval: false, error: { code: 'FLAG_NOT_FOUND' } }));
    await expect(consultar()).rejects.toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
  });

  test.each([500, 503, 408, 429])('%i → 503 con dependency space, sin reintentar', async (status) => {
    responde(status, {});
    await expect(consultar()).rejects.toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      details: [{ field: 'dependency', message: 'space' }],
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['sin conexión', () => Promise.reject(new TypeError('fetch failed'))],
    ['timeout', () => Promise.reject(new DOMException('timeout', 'TimeoutError'))],
    ['un 200 que no es JSON', async () => new Response('<html>', { status: 200 })],
  ])('%s → 503', async (_caso, respuesta) => {
    jest.spyOn(global, 'fetch').mockImplementation(respuesta);
    await expect(consultar()).rejects.toMatchObject({ status: 503 });
  });
});

describe('Circuit breaker de SPACE', () => {
  /** Breaker nuevo, sin las llamadas de los tests anteriores. */
  const clienteNuevo = () => {
    let cliente;
    jest.isolateModules(() => {
      cliente = require('../../src/clients/space');
    });
    return cliente;
  };
  const repetir = async (cliente, veces) => {
    for (let i = 0; i < veces; i += 1) await cliente.consultarFuncionalidad(CLUB, 'rankingClub', 'r').catch(() => {});
  };

  test('tras 5 fallos se abre: responde 503 sin llamar a SPACE', async () => {
    const cliente = clienteNuevo();
    responde(503, {});
    await repetir(cliente, 5);
    expect(cliente.circuit.opened).toBe(true);
    await expect(cliente.consultarFuncionalidad(CLUB, 'rankingClub', 'r')).rejects.toMatchObject({ status: 503 });
    expect(fetch).toHaveBeenCalledTimes(5);
    cliente.circuit.shutdown();
  });

  test('los 404 de clubes inventados no lo abren', async () => {
    const cliente = clienteNuevo();
    responde(404, {});
    await repetir(cliente, 10);
    expect(cliente.circuit.opened).toBe(false);
    cliente.circuit.shutdown();
  });
});
