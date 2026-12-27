// Contra el contenedor levantado: docker compose -f infra/pricing/mock/docker-compose.yml up --build -d
const BASE = process.env.SPACE_URL || 'http://localhost:5403';
// La misma que SPACE_MOCK_API_KEY si se levantó el compose con ella; si no, cualquiera vale.
const KEY = process.env.SPACE_MOCK_API_KEY || process.env.SPACE_API_KEY || 'org_outofprocess';
const BASICO = '65a000000000000000000001';
const PRO = '65a000000000000000000002';
const BASICO_PACK = '65a000000000000000000004';
const NUEVO = '65a0000000000000000000bb';

async function call(method, path, { body, key = KEY } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (key) headers['x-api-key'] = key;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

beforeAll(() => call('POST', '/__mock/reset'));
afterAll(() => call('POST', '/__mock/up'));

describe('mock de SPACE en contenedor', () => {
  test('responde al healthcheck', async () => {
    const res = await call('GET', '/api/v1/healthcheck', { key: null });
    expect(res.status).toBe(200);
  });

  test('pide la API key', async () => {
    const res = await call('POST', `/api/v1/features/${PRO}/padelcloud-pistas`, { key: null });
    expect(res.status).toBe(401);
  });

  test('carga el pricing de la imagen: Básico sin torneos y Pro con torneos', async () => {
    expect((await call('POST', `/api/v1/features/${BASICO}/padelcloud-torneos`)).body.eval).toBe(false);
    expect((await call('POST', `/api/v1/features/${PRO}/padelcloud-torneos`)).body.eval).toBe(true);
  });

  test('consume y revierte una reserva', async () => {
    const consumo = await call('POST', `/api/v1/features/${PRO}/padelcloud-reservasOnline`, { body: { 'padelcloud-reservasMes': 1 } });
    expect(consumo.body.consumptionId).toEqual(expect.any(String));
    const revert = await call('POST', `/api/v1/features/${PRO}/padelcloud-reservasOnline?revert=true&consumptionId=${consumo.body.consumptionId}`);
    expect(revert.status).toBe(204);
  });

  test('el pricing token trae los límites con los add-ons', async () => {
    const { body } = await call('POST', `/api/v1/features/${BASICO_PACK}/pricing-token`);
    const payload = JSON.parse(Buffer.from(body.pricingToken.split('.')[1], 'base64url').toString());
    expect(payload.pricingContext.usageLimits['padelcloud-maxPistas']).toBe(4);
  });

  test('crea, cambia y elimina un contrato', async () => {
    const creado = await call('POST', '/api/v1/contracts', { body: {
      userContact: { userId: NUEVO, username: 'Club out-of-process' },
      subscriptionPlans: { padelcloud: 'basico' },
      subscriptionAddOns: {},
    } });
    expect(creado.status).toBe(201);
    const cambiado = await call('PUT', `/api/v1/contracts/${NUEVO}?keepBillingPeriod=true`, {
      body: { subscriptionPlans: { padelcloud: 'pro' }, subscriptionAddOns: {} },
    });
    expect(cambiado.body.subscriptionPlans).toEqual({ padelcloud: 'pro' });
    expect((await call('DELETE', `/api/v1/contracts/${NUEVO}`)).status).toBe(204);
  });

  test('/__mock/down hace que responda 503', async () => {
    await call('POST', '/__mock/down');
    expect((await call('POST', `/api/v1/features/${PRO}/padelcloud-pistas`)).status).toBe(503);
    await call('POST', '/__mock/up');
    expect((await call('POST', `/api/v1/features/${PRO}/padelcloud-pistas`)).status).toBe(200);
  });
});
