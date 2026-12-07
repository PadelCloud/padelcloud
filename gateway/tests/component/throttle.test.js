const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { token } = require('../helpers/token');

// El limiter es un singleton del módulo: cada test reconstruye la app con jest.resetModules
// para empezar con el contador a cero. El middleware intermedio imita al gateway real:
// sin token req.user no existe y la clave es la IP.
function buildApp() {
  jest.resetModules();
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

async function sendN(app, n, headers = {}) {
  let res;
  for (let i = 0; i < n; i++) res = await request(app).get('/test').set(headers);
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
