// Cliente de SPACE (B3) con el HTTP simulado. Formato de las respuestas: infra/pricing/README.md.
const SPACE = 'http://localhost:5403/api/v1';
const CLUB = '65a000000000000000000002';
const KEY = process.env.SPACE_API_KEY;

let space;
let fetchMock;

// Cada test parte de un módulo nuevo: el estado del circuit breaker no pasa de un test a otro.
beforeEach(() => {
  jest.resetModules();
  space = require('../../src/clients/space');
  fetchMock = jest.spyOn(globalThis, 'fetch');
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const noContent = () => new Response(null, { status: 204 });
const respond = (...responses) => responses.forEach((res) => fetchMock.mockResolvedValueOnce(res));

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1);
  return { url, method: init.method, headers: init.headers, body: init.body && JSON.parse(init.body), signal: init.signal };
};

// Token como el que devuelve SPACE: solo se lee el payload (README §3.2).
const pricingToken = (payload) => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'ES256', typ: 'JWT' })}.${part(payload)}.firma`;
};
const tokenWith = (usageLimits, subscriptionContext = {}) =>
  json(200, { pricingToken: pricingToken({ pricingContext: { features: {}, usageLimits }, subscriptionContext }) });

const RESET = '2027-01-16T19:08:01.315Z';
const contractWith = (plan, addOns) => ({
  userContact: { userId: CLUB, username: CLUB },
  usageLevels: { padelcloud: { reservasMes: { resetTimeStamp: RESET, consumed: 0 }, torneosMes: { resetTimeStamp: RESET, consumed: 0 } } },
  subscriptionPlans: { padelcloud: plan },
  subscriptionAddOns: addOns ? { padelcloud: addOns } : {},
});

const expectAppError = async (promise, status, code) => {
  const err = await promise.catch((e) => e);
  expect(err).toMatchObject({ name: 'AppError', status, code });
  return err;
};
const SPACE_DOWN = [{ field: 'dependency', message: 'space' }];

describe('evaluateFeature', () => {
  test('devuelve allowed: true si el plan del club incluye la funcionalidad', async () => {
    respond(json(200, { eval: true, limit: { 'padelcloud-torneosMes': 2 }, used: { 'padelcloud-torneosMes': 0 }, error: null }));

    await expect(space.evaluateFeature(CLUB, 'torneos')).resolves.toEqual({ allowed: true });
    expect(lastCall()).toMatchObject({ url: `${SPACE}/features/${CLUB}/padelcloud-torneos`, method: 'POST' });
  });

  test('devuelve allowed: false si el plan no la incluye', async () => {
    respond(json(200, { eval: false, limit: { 'padelcloud-torneosMes': 0 }, used: { 'padelcloud-torneosMes': 0 }, error: null }));

    await expect(space.evaluateFeature(CLUB, 'torneos')).resolves.toEqual({ allowed: false });
  });

  test('manda la API key y reenvía el X-Request-Id', async () => {
    respond(json(200, { eval: true, limit: null, used: null, error: null }));

    await space.evaluateFeature(CLUB, 'pistas', { requestId: 'req-123' });
    expect(lastCall().headers).toMatchObject({ 'x-api-key': KEY, 'X-Request-Id': 'req-123' });
  });

  test('un id de funcionalidad que SPACE no conoce (FLAG_NOT_FOUND) da 500, no un 403', async () => {
    respond(json(200, { eval: false, limit: null, used: null, error: { code: 'FLAG_NOT_FOUND', message: 'Flag not found' } }));

    await expectAppError(space.evaluateFeature(CLUB, 'pistaz'), 500, 'INTERNAL_ERROR');
  });

  test('un club sin contrato en SPACE da 500', async () => {
    respond(json(404, { error: `Contract with userId ${CLUB} not found` }));

    await expectAppError(space.evaluateFeature(CLUB, 'pistas'), 500, 'INTERNAL_ERROR');
  });
});

describe('getLimit', () => {
  test('lee el valor del límite del pricing token', async () => {
    respond(tokenWith({ 'padelcloud-maxPistas': 8 }));

    await expect(space.getLimit(CLUB, 'maxPistas')).resolves.toEqual({ limit: 8, used: null });
    expect(lastCall()).toMatchObject({ url: `${SPACE}/features/${CLUB}/pricing-token`, method: 'POST' });
  });

  test('en un límite renovable devuelve también lo consumido', async () => {
    respond(tokenWith({ 'padelcloud-reservasMes': 1000 }, { 'padelcloud-reservasMes': 37 }));

    await expect(space.getLimit(CLUB, 'reservasMes')).resolves.toEqual({ limit: 1000, used: 37 });
  });

  test('un límite ilimitado (1.000.000 en SPACE) se devuelve como Infinity', async () => {
    respond(tokenWith({ 'padelcloud-maxPistas': 1000000 }));

    await expect(space.getLimit(CLUB, 'maxPistas')).resolves.toEqual({ limit: Infinity, used: null });
  });

  test.each([
    ['sin pricingToken', json(200, {})],
    ['con un token mal formado', json(200, { pricingToken: 'no-es-un-jwt' })],
    ['sin pricingContext', json(200, { pricingToken: pricingToken({}) })],
  ])('una respuesta %s da 500 INTERNAL_ERROR con el detalle en el log', async (_caso, res) => {
    respond(res);

    await expectAppError(space.getLimit(CLUB, 'maxPistas'), 500, 'INTERNAL_ERROR');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('SPACE'));
  });

  test('un límite que no está en el pricing da 500', async () => {
    respond(tokenWith({ 'padelcloud-maxPistas': 8 }));

    await expectAppError(space.getLimit(CLUB, 'maxPistaz'), 500, 'INTERNAL_ERROR');
  });
});

describe('contratos', () => {
  test('getContract devuelve el plan y los add-ons, con 0 en los que no tiene', async () => {
    respond(json(200, contractWith('pro', { packReservas: 1 })));

    await expect(space.getContract(CLUB)).resolves.toEqual({ plan: 'pro', addOns: { packPistas: 0, packReservas: 1 }, renovacion: RESET });
    expect(lastCall()).toMatchObject({ url: `${SPACE}/contracts/${CLUB}`, method: 'GET' });
  });

  test('getContract sin resetTimeStamp en el contrato devuelve el plan con renovacion: null', async () => {
    respond(json(200, { ...contractWith('pro'), usageLevels: {} }));

    await expect(space.getContract(CLUB)).resolves.toEqual({ plan: 'pro', addOns: { packPistas: 0, packReservas: 0 }, renovacion: null });
  });

  test('createContract da de alta el contrato del club en Básico, sin add-ons', async () => {
    respond(json(201, contractWith('basico')));

    await expect(space.createContract(CLUB, { plan: 'basico' })).resolves.toEqual({ plan: 'basico', addOns: { packPistas: 0, packReservas: 0 } });
    expect(lastCall()).toMatchObject({
      url: `${SPACE}/contracts`,
      method: 'POST',
      body: {
        userContact: { userId: CLUB, username: CLUB },
        billingPeriod: { autoRenew: true, renewalDays: 30 },
        subscriptionPlans: { padelcloud: 'basico' },
        subscriptionAddOns: {},
      },
    });
  });

  test('createContract guarda el nombre del club como username si se le pasa', async () => {
    respond(json(201, contractWith('basico')));

    await space.createContract(CLUB, { plan: 'basico', nombre: 'Club Pádel Nervión' });
    expect(lastCall().body.userContact).toEqual({ userId: CLUB, username: 'Club Pádel Nervión' });
  });

  test('updateContract cambia el plan sin reiniciar la facturación y no manda los add-ons a 0', async () => {
    respond(json(200, contractWith('pro', { packPistas: 2 })));

    await expect(space.updateContract(CLUB, { plan: 'pro', addOns: { packPistas: 2, packReservas: 0 } }))
      .resolves.toEqual({ plan: 'pro', addOns: { packPistas: 2, packReservas: 0 } });
    expect(lastCall()).toMatchObject({
      url: `${SPACE}/contracts/${CLUB}?keepBillingPeriod=true`,
      method: 'PUT',
      body: { subscriptionPlans: { padelcloud: 'pro' }, subscriptionAddOns: { padelcloud: { packPistas: 2 } } },
    });
  });

  // Errores de validación de SPACE con su forma real (infra/pricing/README.md §5).
  const invalidSubscription = (status, code, path) =>
    json(status, { error: 'Invalid subscription: …', errors: [{ code, service: 'padelcloud', path, message: `${code} in the request organization` }] });

  test.each([
    ['un pack en Premium', 400, 'ADDON_NOT_AVAILABLE', 'subscriptionAddOns.padelcloud.packPistas', 'addOns.packPistas'],
    ['una cantidad fuera de 1–10', 400, 'QUANTITY_OUT_OF_RANGE', 'subscriptionAddOns.padelcloud.packReservas', 'addOns.packReservas'],
    ['un plan que no existe', 404, 'PLAN_NOT_FOUND', 'subscriptionPlans.padelcloud', 'plan'],
  ])('updateContract con %s da 400 VALIDATION_ERROR con el campo de nuestra API', async (_caso, status, code, path, field) => {
    respond(invalidSubscription(status, code, path));

    const err = await expectAppError(space.updateContract(CLUB, { plan: 'premium', addOns: { packPistas: 1 } }), 400, 'VALIDATION_ERROR');
    expect(err.details).toEqual([{ field, message: expect.stringContaining(code) }]);
  });

  test('updateContract de un club sin contrato sigue dando 500, no 400', async () => {
    respond(json(404, { error: `Contract with userId ${CLUB} not found` }));

    await expectAppError(space.updateContract(CLUB, { plan: 'pro', addOns: {} }), 500, 'INTERNAL_ERROR');
  });

  test('updateContract sin add-ons manda subscriptionAddOns vacío', async () => {
    respond(json(200, contractWith('premium')));

    await space.updateContract(CLUB, { plan: 'premium', addOns: { packPistas: 0, packReservas: 0 } });
    expect(lastCall().body.subscriptionAddOns).toEqual({});
  });

  test('deleteContract elimina el contrato', async () => {
    respond(noContent());

    await expect(space.deleteContract(CLUB)).resolves.toBeUndefined();
    expect(lastCall()).toMatchObject({ url: `${SPACE}/contracts/${CLUB}`, method: 'DELETE' });
  });

  test('deleteContract con un 404 que no es de SPACE (URL mal configurada) da 500', async () => {
    respond(new Response('Cannot DELETE /api/v1/api/v1/contracts/x', { status: 404 }));

    await expectAppError(space.deleteContract(CLUB), 500, 'INTERNAL_ERROR');
  });

  test('deleteContract de un contrato que ya no existe no falla', async () => {
    respond(json(404, { error: `Contract with userId ${CLUB} not found` }));

    await expect(space.deleteContract(CLUB)).resolves.toBeUndefined();
  });
});

describe('SPACE caído', () => {
  test('un 5xx da 503 SERVICE_UNAVAILABLE con la dependencia', async () => {
    respond(json(503, { error: 'Service unavailable' }));

    const err = await expectAppError(space.evaluateFeature(CLUB, 'pistas'), 503, 'SERVICE_UNAVAILABLE');
    expect(err.details).toEqual(SPACE_DOWN);
  });

  test('pasados 3 s sin respuesta da 503', async () => {
    const timeoutSpy = jest.spyOn(AbortSignal, 'timeout');
    fetchMock.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));

    const err = await expectAppError(space.getContract(CLUB), 503, 'SERVICE_UNAVAILABLE');
    expect(err.details).toEqual(SPACE_DOWN);
    expect(lastCall().signal).toBeInstanceOf(AbortSignal);
    expect(timeoutSpy).toHaveBeenCalledWith(3000);
  });

  test('un error de red da 503', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));

    await expectAppError(space.createContract(CLUB, { plan: 'basico' }), 503, 'SERVICE_UNAVAILABLE');
  });

  test('una API key mal configurada (401) da 500 y no abre el breaker', async () => {
    fetchMock.mockImplementation(async () => json(401, { error: 'Invalid Organization API Key' }));

    for (let i = 0; i < 10; i += 1) await expectAppError(space.getContract(CLUB), 500, 'INTERNAL_ERROR');
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  test('un 200 que no es JSON (SPACE_URL apuntando a otra web) da 500 y no abre el breaker', async () => {
    fetchMock.mockImplementation(async () => new Response('<!DOCTYPE html><html></html>', { status: 200 }));

    for (let i = 0; i < 10; i += 1) await expectAppError(space.getContract(CLUB), 500, 'INTERNAL_ERROR');
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  test('con el breaker abierto responde 503 sin llamar a SPACE', async () => {
    fetchMock.mockImplementation(async () => json(503, { error: 'Service unavailable' }));
    for (let i = 0; i < 5; i += 1) await expectAppError(space.getContract(CLUB), 503, 'SERVICE_UNAVAILABLE');
    fetchMock.mockClear();

    const err = await expectAppError(space.evaluateFeature(CLUB, 'pistas'), 503, 'SERVICE_UNAVAILABLE');
    expect(err.details).toEqual(SPACE_DOWN);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('con el breaker abierto no escribe en el log cada petición rechazada', async () => {
    fetchMock.mockImplementation(async () => json(503, { error: 'Service unavailable' }));
    for (let i = 0; i < 5; i += 1) await expectAppError(space.getContract(CLUB), 503, 'SERVICE_UNAVAILABLE');
    console.error.mockClear();

    for (let i = 0; i < 3; i += 1) await expectAppError(space.getContract(CLUB), 503, 'SERVICE_UNAVAILABLE');
    expect(console.error).not.toHaveBeenCalled();
  });

  test('pasados 30 s, si SPACE vuelve a responder el breaker se cierra', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    try {
      jest.resetModules();
      space = require('../../src/clients/space');
      fetchMock.mockImplementation(async () => json(503, { error: 'Service unavailable' }));
      for (let i = 0; i < 5; i += 1) await expectAppError(space.getContract(CLUB), 503, 'SERVICE_UNAVAILABLE');

      jest.advanceTimersByTime(30_000);
      fetchMock.mockImplementation(async () => json(200, contractWith('pro')));

      await expect(space.getContract(CLUB)).resolves.toMatchObject({ plan: 'pro' });
      await expect(space.getContract(CLUB)).resolves.toMatchObject({ plan: 'pro' });
      expect(fetchMock).toHaveBeenCalledTimes(7);
    } finally {
      jest.useRealTimers();
    }
  });
});
