const request = require('supertest');
const app = require('../../src/app');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('X-Request-Id', () => {
  test('reutiliza el que llega del gateway', async () => {
    const res = await request(app).get('/api/v1/no-existe').set('X-Request-Id', 'req-gateway-1');

    expect(res.headers['x-request-id']).toBe('req-gateway-1');
  });

  test('genera un UUID si la petición no lo trae', async () => {
    const res = await request(app).get('/api/v1/no-existe');

    expect(res.headers['x-request-id']).toMatch(UUID);
    expect(res.body.requestId).toBe(res.headers['x-request-id']);
  });

  test('registra cada petición con su id, método, ruta y estado', async () => {
    await request(app).get('/api/v1/no-existe').set('X-Request-Id', 'req-log');

    expect(console.info).toHaveBeenCalledWith(expect.stringMatching(/^\[req-log\] GET \/api\/v1\/no-existe 404 \d+ms$/));
  });
});
