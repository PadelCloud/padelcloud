const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { token } = require('../helpers/token');

function buildApp(spaceStub) {
  jest.resetModules();
  if (spaceStub) Object.assign(require('../../src/clients/space').space, spaceStub);
  const app = express();
  app.use(require('../../src/middlewares/requestId'));
  app.use((req, _res, next) => {
    const t = (req.get('Authorization') || '').replace(/^Bearer /, '');
    if (t) req.user = jwt.verify(t, process.env.JWT_PUBLIC_KEY, { algorithms: ['RS256'] });
    next();
  });
  app.use(require('../../src/middlewares/throttle'));
  app.get('/test', (req, res) => res.json({ ok: true }));
  app.use(require('../../src/middlewares/errors').errorHandler);
  return app;
}

async function sendN(app, n, headers = {}, path = '/test') {
  let res;
  for (let i = 0; i < n; i++) res = await request(app).get(path).set(headers);
  return res;
}

describe('throttling del gateway (comunicacion.md §6)', () => {
  test(
    'permite 120 peticiones por minuto y devuelve 429 en la 121',
    async () => {
      const app = buildApp();
      await sendN(app, 120);
      const res = await request(app).get('/test').set('X-Request-Id', 'req-429');
      expect(res.status).toBe(429);
      expect(res.body).toEqual({
        error: 'TOO_MANY_REQUESTS',
        message: expect.stringContaining('Demasiadas peticiones'),
        requestId: 'req-429',
      });
      expect(res.headers['retry-after']).toMatch(/^\d+$/);
      expect(res.headers['ratelimit-limit']).toBe('120');
      expect(res.headers['ratelimit-remaining']).toBe('0');
      expect(res.headers['ratelimit-reset']).toMatch(/^\d+$/);
    },
    30_000
  );

  test(
    'con token la clave es el sub: cada jugador tiene su propia bolsa',
    async () => {
      const app = buildApp();
      const a = { Authorization: `Bearer ${token({ sub: 'jugador-a' })}` };
      const b = { Authorization: `Bearer ${token({ sub: 'jugador-b' })}` };
      await sendN(app, 120, a);
      expect((await request(app).get('/test').set(a)).status).toBe(429);
      expect((await request(app).get('/test').set(b)).status).toBe(200);
    },
    30_000
  );

  const RANKING = '/api/v1/ranking';
  const fromIp = (app, xff) => request(app).get(RANKING).set('X-Forwarded-For', xff);

  function buildGateway(trustProxy) {
    jest.resetModules();
    process.env.TRUST_PROXY = trustProxy;
    const app = require('../../src/app');
    delete process.env.TRUST_PROXY;
    return app;
  }

  test.each([
    ['1', 503],
    ['', 429],
  ])(
    'con TRUST_PROXY="%s" otra IP en X-Forwarded-For recibe %i tras agotar la primera',
    async (trustProxy, expected) => {
      const app = buildGateway(trustProxy);
      await sendN(app, 120, { 'X-Forwarded-For': '203.0.113.1' }, RANKING);
      expect((await fromIp(app, '203.0.113.1')).status).toBe(429);
      expect((await fromIp(app, '203.0.113.2')).status).toBe(expected);
    },
    30_000
  );

  test(
    'con TRUST_PROXY por redes cada cliente detrás del ingress tiene su bolsa y no puede falsear su IP',
    async () => {
      const app = buildGateway('loopback, uniquelocal');
      await sendN(app, 120, { 'X-Forwarded-For': '203.0.113.1, 10.0.0.5' }, RANKING);
      expect((await fromIp(app, '203.0.113.1, 10.0.0.5')).status).toBe(429);
      expect((await fromIp(app, '203.0.113.2, 10.0.0.5')).status).toBe(503);
      expect((await fromIp(app, '198.51.100.9, 203.0.113.1, 10.0.0.5')).status).toBe(429);
    },
    30_000
  );

  test(
    'las peticiones con token no consumen la bolsa de la IP',
    async () => {
      const app = buildApp();
      const auth = { Authorization: `Bearer ${token({ sub: 'jugador-a' })}` };
      await sendN(app, 120, auth);
      expect((await request(app).get('/test')).status).toBe(200);
    },
    30_000
  );
});

describe('throttling por plan del club (admin_club)', () => {
  afterEach(() => jest.restoreAllMocks());

  const CLUB = '65a000000000000000000002';
  const admin = (claims = {}) => ({ Authorization: `Bearer ${token({ sub: crypto.randomUUID(), rol: 'admin_club', clubId: CLUB, ...claims })}` });
  const limitOf = async (app, headers) => (await request(app).get('/test').set(headers)).headers['ratelimit-limit'];

  test('aplica peticionesMinuto del plan del club y devuelve 429 al superarlo', async () => {
    const peticionesMinuto = jest.fn().mockResolvedValue(3);
    const app = buildApp({ enabled: true, peticionesMinuto });
    const headers = admin();
    await sendN(app, 3, headers);
    const res = await request(app).get('/test').set(headers);

    expect(res.status).toBe(429);
    expect(res.headers['ratelimit-limit']).toBe('3');
    expect(peticionesMinuto).toHaveBeenCalledWith(CLUB);
  });

  test('todos los admin del mismo club comparten la cuota', async () => {
    const app = buildApp({ enabled: true, peticionesMinuto: jest.fn().mockResolvedValue(3) });
    await sendN(app, 3, admin());
    expect((await request(app).get('/test').set(admin())).status).toBe(429);
    expect((await request(app).get('/test').set(admin({ clubId: '65a000000000000000000003' }))).status).toBe(200);
  });

  test('si SPACE falla aplica el límite del plan Básico (60)', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const app = buildApp({ enabled: true, peticionesMinuto: jest.fn().mockRejectedValue(new Error('SPACE respondió 503')) });
    expect(await limitOf(app, admin())).toBe('60');
  });

  test('sin SPACE_URL aplica el límite del plan Básico sin llamar a SPACE', async () => {
    const peticionesMinuto = jest.fn();
    const app = buildApp({ enabled: false, peticionesMinuto });
    expect(await limitOf(app, admin())).toBe('60');
    expect(peticionesMinuto).not.toHaveBeenCalled();
  });

  test('los jugadores y los admin sin club siguen con 120 y no se pregunta a SPACE', async () => {
    const peticionesMinuto = jest.fn();
    const app = buildApp({ enabled: true, peticionesMinuto });
    expect(await limitOf(app, { Authorization: `Bearer ${token()}` })).toBe('120');
    expect(await limitOf(app, admin({ clubId: undefined }))).toBe('120');
    expect(peticionesMinuto).not.toHaveBeenCalled();
  });
});
