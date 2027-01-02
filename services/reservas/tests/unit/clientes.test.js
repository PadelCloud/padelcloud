const { createHttpClient } = require('../../src/clients/http');
const clubes = require('../../src/clients/clubes');
const space = require('../../src/clients/space');

const respuesta = (status, body = {}) => ({ ok: status < 400, status, json: async () => body });
let fetchMock;

beforeEach(() => {
  fetchMock = jest.spyOn(globalThis, 'fetch');
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => [clubes, space].forEach(({ breaker }) => breaker.shutdown()));

describe('Cliente HTTP entre servicios', () => {
  let http;
  beforeEach(() => {
    http = createHttpClient({ nombre: 'Prueba', baseUrl: 'http://prueba', esperasMs: [0, 0], breaker: { volumeThreshold: 3, errorThresholdPercentage: 50 } });
  });
  afterEach(() => http.breaker.shutdown());

  it('reintenta un GET que falla', async () => {
    fetchMock.mockResolvedValueOnce(respuesta(503)).mockResolvedValue(respuesta(200, { ok: true }));

    await expect(http.get('/a')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('no reintenta un POST ni un 4xx', async () => {
    fetchMock.mockResolvedValueOnce(respuesta(503)).mockResolvedValueOnce(respuesta(404));

    await expect(http.post('/a')).rejects.toThrow('Prueba respondió 503');
    await expect(http.get('/a')).rejects.toThrow('Prueba respondió 404');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('abre el circuito si el servicio está caído', async () => {
    fetchMock.mockResolvedValue(respuesta(500));

    await expect(http.get('/a')).rejects.toThrow();
    await expect(http.get('/a')).rejects.toMatchObject({ code: 'EOPENBREAKER' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('Clubes', () => {
  it('pide la pista de un club', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { id: 'p1' }));

    await expect(clubes.obtenerPista('c1', 'p1')).resolves.toEqual({ id: 'p1' });
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/v1\/clubes\/c1\/pistas\/p1$/);
  });

  it('devuelve null si la pista no existe', async () => {
    fetchMock.mockResolvedValue(respuesta(404));

    await expect(clubes.obtenerPista('c1', 'p1')).resolves.toBeNull();
  });
});

describe('SPACE', () => {
  it.each([[true, true], [false, false], [undefined, false]])('con eval %s devuelve %s', async (valor, esperado) => {
    fetchMock.mockResolvedValue(respuesta(200, { eval: valor }));

    await expect(space.tieneCancelacionLluvia('c1')).resolves.toBe(esperado);
    const [url, { method }] = fetchMock.mock.calls[0];
    expect(method).toBe('POST');
    expect(url).toMatch(/\/api\/v1\/features\/c1\/padelcloud-cancelacionLluvia$/);
  });

  it('si falla, lanza: sin saber el plan no se decide nada', async () => {
    fetchMock.mockResolvedValue(respuesta(401));

    await expect(space.tieneCancelacionLluvia('c1')).rejects.toThrow('SPACE respondió 401');
  });
});

describe('Cliente de SPACE · límites y consumo', () => {
  const token = (usageLimits) => `x.${Buffer.from(JSON.stringify({ pricingContext: { usageLimits } })).toString('base64url')}.y`;
  const cuerpoDe = (llamada) => JSON.parse(fetchMock.mock.calls[llamada][1].body);
  beforeEach(() => space.olvidarCache());

  it('lee un límite del pricing token y lo guarda 60 s por club', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { pricingToken: token({ 'padelcloud-antelacionDias': 7 }) }));

    await expect(space.limite('c1', 'antelacionDias')).resolves.toBe(7);
    await expect(space.limite('c1', 'antelacionDias')).resolves.toBe(7);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/features\/c1\/pricing-token$/);
  });

  it('consume mandando la cantidad del límite en el cuerpo', async () => {
    fetchMock.mockResolvedValue(respuesta(200, {
      eval: true, limit: { 'padelcloud-reservasMes': 100 }, consumptionId: 'abc',
    }));

    await expect(space.consumir('c1', 'reservasOnline', 'reservasMes')).resolves
      .toEqual({ cabe: true, consumptionId: 'abc', limite: 100 });
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/features\/c1\/padelcloud-reservasOnline$/);
    expect(cuerpoDe(0)).toEqual({ 'padelcloud-reservasMes': 1 });
  });

  it('revierte con revert=true y el consumptionId (204 sin cuerpo)', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 204, json: async () => { throw new Error('sin cuerpo'); } });

    await expect(space.revertir('c1', 'reservasOnline', 'abc')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toMatch(/padelcloud-reservasOnline\?revert=true&consumptionId=abc$/);
  });
});
