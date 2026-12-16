const request = require('supertest');
const { createApp } = require('../../src/app');

const KEY = 'org_test';
const BASICO = '65a000000000000000000001';
const PRO = '65a000000000000000000002';
const PREMIUM = '65a000000000000000000003';
const BASICO_PACK = '65a000000000000000000004';
const PRO_PACK = '65a000000000000000000005';
const AGOTADO = '65a000000000000000000006';

let app;
beforeEach(() => {
  app = createApp({ apiKey: KEY });
});

const evaluate = (club, feature, body) => {
  const req = request(app).post(`/api/v1/features/${club}/padelcloud-${feature}`).set('x-api-key', KEY);
  return body ? req.send(body) : req;
};
const token = async (club) => {
  const res = await request(app).post(`/api/v1/features/${club}/pricing-token`).set('x-api-key', KEY);
  return JSON.parse(Buffer.from(res.body.pricingToken.split('.')[1], 'base64url').toString());
};
const contract = (club, body) => ({
  userContact: { userId: club, username: 'Club nuevo' },
  subscriptionPlans: { padelcloud: 'basico' },
  subscriptionAddOns: {},
  ...body,
});

describe('autenticación y salud', () => {
  test('el healthcheck no pide API key', async () => {
    const res = await request(app).get('/api/v1/healthcheck');
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Service is up and running!');
  });

  test('devuelve 401 sin x-api-key', async () => {
    const res = await request(app).post(`/api/v1/features/${PRO}/padelcloud-pistas`);
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/API Key not found/);
  });

  test('devuelve 401 con una API key distinta de SPACE_API_KEY', async () => {
    const res = await request(app).post(`/api/v1/features/${PRO}/padelcloud-pistas`).set('x-api-key', 'org_otra');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Invalid Organization API Key');
  });

  test('sin SPACE_API_KEY acepta cualquier clave no vacía', async () => {
    app = createApp({ apiKey: '' });
    const res = await request(app).post(`/api/v1/features/${PRO}/padelcloud-pistas`).set('x-api-key', 'cualquiera');
    expect(res.status).toBe(200);
  });
});

describe('evaluar funcionalidades', () => {
  test('una funcionalidad fuera del plan da eval false', async () => {
    const res = await evaluate(BASICO, 'torneos');
    expect(res.body).toEqual({ eval: false, limit: { 'padelcloud-torneosMes': 0 }, used: { 'padelcloud-torneosMes': 0 }, error: null });
  });

  test('una funcionalidad del plan da eval true con su límite', async () => {
    const res = await evaluate(PRO, 'torneos');
    expect(res.body).toEqual({ eval: true, limit: { 'padelcloud-torneosMes': 2 }, used: { 'padelcloud-torneosMes': 0 }, error: null });
  });

  test('una funcionalidad sin límite consumible devuelve limit y used a null', async () => {
    const res = await evaluate(PREMIUM, 'destacadoCercania');
    expect(res.body).toEqual({ eval: true, limit: null, used: null, error: null });
  });

  test('el add-on packReservas suma 500 al límite', async () => {
    const res = await evaluate(PRO_PACK, 'reservasOnline');
    expect(res.body.limit).toEqual({ 'padelcloud-reservasMes': 1500 });
  });

  test('con el límite agotado eval es false', async () => {
    const res = await evaluate(AGOTADO, 'reservasOnline');
    expect(res.body).toMatchObject({ eval: false, limit: { 'padelcloud-reservasMes': 100 }, used: { 'padelcloud-reservasMes': 100 } });
  });

  test('una funcionalidad inexistente da FLAG_NOT_FOUND con 200', async () => {
    const res = await evaluate(PRO, 'noExiste');
    expect(res.status).toBe(200);
    expect(res.body.error.code).toBe('FLAG_NOT_FOUND');
  });

  test('un club sin contrato da 404', async () => {
    const res = await evaluate('65a0000000000000000000ff', 'pistas');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Contract with userId 65a0000000000000000000ff not found');
  });

  test('evaluar todas devuelve un mapa de booleanos', async () => {
    const res = await request(app).post(`/api/v1/features/${PRO}`).set('x-api-key', KEY);
    expect(res.body['padelcloud-matchmaking']).toBe(true);
    expect(res.body['padelcloud-rankingClub']).toBe(false);
    expect(res.body).not.toHaveProperty('padelcloud-soporte');
  });
});

describe('consumo', () => {
  test('consume y devuelve consumptionId', async () => {
    const res = await evaluate(PRO, 'reservasOnline', { 'padelcloud-reservasMes': 1 });
    expect(res.body).toMatchObject({ eval: true, used: { 'padelcloud-reservasMes': 1 } });
    expect(res.body.consumptionId).toEqual(expect.any(String));
  });

  test('acepta el consumo que deja el límite justo lleno', async () => {
    await evaluate(BASICO, 'reservasOnline', { 'padelcloud-reservasMes': 99 });
    const res = await evaluate(BASICO, 'reservasOnline', { 'padelcloud-reservasMes': 1 });
    expect(res.body).toMatchObject({ eval: true, used: { 'padelcloud-reservasMes': 100 } });
  });

  test('rechaza el consumo que supera el límite sin consumir', async () => {
    const res = await evaluate(AGOTADO, 'reservasOnline', { 'padelcloud-reservasMes': 1 });
    expect(res.body).toEqual({ eval: false, limit: { 'padelcloud-reservasMes': 100 }, used: { 'padelcloud-reservasMes': 101 }, error: null });
    const after = await evaluate(AGOTADO, 'reservasOnline');
    expect(after.body.used).toEqual({ 'padelcloud-reservasMes': 100 });
  });

  test('acepta una cantidad negativa si la funcionalidad está disponible, sin bajar de 0', async () => {
    await evaluate(PRO, 'reservasOnline', { 'padelcloud-reservasMes': 1 });
    const res = await evaluate(PRO, 'reservasOnline', { 'padelcloud-reservasMes': -2 });
    expect(res.body).toMatchObject({ eval: true, used: { 'padelcloud-reservasMes': 0 } });
  });

  test('rechaza una cantidad negativa con el límite lleno', async () => {
    const res = await evaluate(AGOTADO, 'reservasOnline', { 'padelcloud-reservasMes': -1 });
    expect(res.body).toMatchObject({ eval: false, used: { 'padelcloud-reservasMes': 99 } });
    expect(res.body.consumptionId).toBeUndefined();
  });

  test('no consume en una funcionalidad fuera del plan', async () => {
    const res = await evaluate(BASICO, 'torneos', { 'padelcloud-torneosMes': 1 });
    expect(res.body.eval).toBe(false);
    expect(res.body.consumptionId).toBeUndefined();
  });

  test('revertir devuelve 204 y libera el consumo', async () => {
    const { body } = await evaluate(PRO, 'reservasOnline', { 'padelcloud-reservasMes': 1 });
    const res = await request(app)
      .post(`/api/v1/features/${PRO}/padelcloud-reservasOnline?revert=true&consumptionId=${body.consumptionId}`)
      .set('x-api-key', KEY);
    expect(res.status).toBe(204);
    expect((await evaluate(PRO, 'reservasOnline')).body.used).toEqual({ 'padelcloud-reservasMes': 0 });
  });

  test('revertir un consumo desconocido da 404', async () => {
    const res = await request(app)
      .post(`/api/v1/features/${PRO}/padelcloud-reservasOnline?revert=true&consumptionId=no-existe`)
      .set('x-api-key', KEY);
    expect(res.status).toBe(404);
  });

  test('revertir pasadas 24 h da 404 y mantiene el consumo', async () => {
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const { body } = await evaluate(PRO, 'reservasOnline', { 'padelcloud-reservasMes': 1 });
      clock.mockReturnValue(now + 24 * 60 * 60 * 1000 + 1);
      const res = await request(app)
        .post(`/api/v1/features/${PRO}/padelcloud-reservasOnline?revert=true&consumptionId=${body.consumptionId}`)
        .set('x-api-key', KEY);
      expect(res.status).toBe(404);
      expect((await evaluate(PRO, 'reservasOnline')).body.used).toEqual({ 'padelcloud-reservasMes': 1 });
    } finally {
      clock.mockRestore();
    }
  });
});

describe('pricing token', () => {
  test('trae los límites fijos con los add-ons sumados', async () => {
    const payload = await token(BASICO_PACK);
    expect(payload.pricingContext.usageLimits).toMatchObject({
      'padelcloud-maxPistas': 4, 'padelcloud-maxFotos': 3, 'padelcloud-antelacionDias': 3, 'padelcloud-peticionesMinuto': 60,
    });
    expect(payload.subscription.subscriptionPlans).toEqual({ padelcloud: 'basico' });
    expect(payload.iss).toBe('space');
  });

  test('premium trae sus valores', async () => {
    const payload = await token(PREMIUM);
    expect(payload.pricingContext.usageLimits['padelcloud-antelacionDias']).toBe(14);
    expect(payload.pricingContext.features['padelcloud-rankingClub']).toBe(true);
  });
});

describe('contratos', () => {
  test('crea un contrato con 201 y niveles de uso a 0', async () => {
    const res = await request(app).post('/api/v1/contracts').set('x-api-key', KEY).send(contract('65a0000000000000000000aa'));
    expect(res.status).toBe(201);
    expect(res.body.usageLevels.padelcloud.reservasMes.consumed).toBe(0);
    expect(res.body.subscriptionPlans).toEqual({ padelcloud: 'basico' });
  });

  test('un contrato repetido da 409', async () => {
    const res = await request(app).post('/api/v1/contracts').set('x-api-key', KEY).send(contract(PRO));
    expect(res.status).toBe(409);
  });

  test('sin userContact da 422', async () => {
    const res = await request(app).post('/api/v1/contracts').set('x-api-key', KEY).send({ subscriptionPlans: { padelcloud: 'pro' } });
    expect(res.status).toBe(422);
  });

  test('cambia de plan y se nota en la evaluación', async () => {
    const res = await request(app).put(`/api/v1/contracts/${BASICO}`).set('x-api-key', KEY)
      .send({ subscriptionPlans: { padelcloud: 'pro' }, subscriptionAddOns: {} });
    expect(res.status).toBe(200);
    expect(res.body.history).toHaveLength(1);
    expect((await evaluate(BASICO, 'torneos')).body.eval).toBe(true);
  });

  test('un plan inexistente da 404 PLAN_NOT_FOUND', async () => {
    const res = await request(app).put(`/api/v1/contracts/${BASICO}`).set('x-api-key', KEY)
      .send({ subscriptionPlans: { padelcloud: 'oro' }, subscriptionAddOns: {} });
    expect(res.status).toBe(404);
    expect(res.body.errors[0].code).toBe('PLAN_NOT_FOUND');
  });

  test('un pack en premium da 400 ADDON_NOT_AVAILABLE', async () => {
    const res = await request(app).put(`/api/v1/contracts/${PREMIUM}`).set('x-api-key', KEY)
      .send({ subscriptionPlans: { padelcloud: 'premium' }, subscriptionAddOns: { padelcloud: { packPistas: 1 } } });
    expect(res.status).toBe(400);
    expect(res.body.errors[0].code).toBe('ADDON_NOT_AVAILABLE');
  });

  test.each([0, 11])('un pack con cantidad %i da 400 QUANTITY_OUT_OF_RANGE', async (quantity) => {
    const res = await request(app).put(`/api/v1/contracts/${PRO}`).set('x-api-key', KEY)
      .send({ subscriptionPlans: { padelcloud: 'pro' }, subscriptionAddOns: { padelcloud: { packPistas: quantity } } });
    expect(res.status).toBe(400);
    expect(res.body.errors[0].code).toBe('QUANTITY_OUT_OF_RANGE');
  });

  test('elimina con 204 y después da 404', async () => {
    const del = await request(app).delete(`/api/v1/contracts/${PRO}`).set('x-api-key', KEY);
    expect(del.status).toBe(204);
    const get = await request(app).get(`/api/v1/contracts/${PRO}`).set('x-api-key', KEY);
    expect(get.status).toBe(404);
  });
});

// SPACE (v1.9.1) suma un mes al reset anterior con addMonths de date-fns, que recorta al último
// día del mes: con un alta el 31 de enero, el día se queda en el 28 desde febrero.
describe('renovación de los límites mensuales', () => {
  const CLUB = '65a0000000000000000000bb';
  // Solo se simula la fecha: supertest necesita los temporizadores reales.
  const REAL_TIMERS = ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate',
    'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'];

  beforeEach(() => jest.useFakeTimers({ doNotFake: REAL_TIMERS, now: new Date('2027-01-31T12:00:00.000Z') }));
  afterEach(() => jest.useRealTimers());

  const resetOn = async (date) => {
    jest.setSystemTime(new Date(date));
    const res = await request(app).get(`/api/v1/contracts/${CLUB}`).set('x-api-key', KEY);
    return res.body.usageLevels.padelcloud.reservasMes.resetTimeStamp;
  };

  test('con un alta el día 31, el primer reset es el último día de febrero', async () => {
    const res = await request(app).post('/api/v1/contracts').set('x-api-key', KEY).send(contract(CLUB));
    expect(res.body.usageLevels.padelcloud.reservasMes.resetTimeStamp).toBe('2027-02-28T12:00:00.000Z');
  });

  test('cada renovación suma un mes al reset anterior, no a la fecha de alta', async () => {
    await request(app).post('/api/v1/contracts').set('x-api-key', KEY).send(contract(CLUB));
    expect(await resetOn('2027-03-01T00:00:00.000Z')).toBe('2027-03-28T12:00:00.000Z');
    expect(await resetOn('2027-04-01T00:00:00.000Z')).toBe('2027-04-28T12:00:00.000Z');
  });

  test('si han pasado varios meses, encadena las renovaciones hasta la siguiente', async () => {
    await request(app).post('/api/v1/contracts').set('x-api-key', KEY).send(contract(CLUB));
    expect(await resetOn('2027-05-10T00:00:00.000Z')).toBe('2027-05-28T12:00:00.000Z');
  });
});

describe('control del mock', () => {
  test('/__mock/down hace que todo responda 503 y /__mock/up lo restaura', async () => {
    await request(app).post('/__mock/down');
    expect((await request(app).get('/api/v1/healthcheck')).status).toBe(503);
    expect((await evaluate(PRO, 'pistas')).status).toBe(503);
    await request(app).post('/__mock/up');
    expect((await evaluate(PRO, 'pistas')).status).toBe(200);
  });

  test('MOCK_SPACE_DOWN arranca el mock caído', async () => {
    app = createApp({ apiKey: KEY, down: true });
    expect((await evaluate(PRO, 'pistas')).status).toBe(503);
  });

  test('/__mock/reset vuelve a los datos sembrados', async () => {
    await request(app).delete(`/api/v1/contracts/${PRO}`).set('x-api-key', KEY);
    await request(app).post('/__mock/reset');
    expect((await evaluate(PRO, 'pistas')).status).toBe(200);
  });
});
