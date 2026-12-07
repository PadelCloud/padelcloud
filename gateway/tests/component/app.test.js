const request = require('supertest');
const { token } = require('../helpers/token');

const SERVICE_URL_VARS = ['JUGADORES_URL', 'CLUBES_URL', 'RESERVAS_URL', 'PARTIDOS_URL', 'RANKING_URL'];

let app;

beforeAll(() => {
  for (const name of SERVICE_URL_VARS) delete process.env[name];
  app = require('../../src/app');
});

describe('GET /health', () => {
  test('devuelve 200 ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'gateway' });
    expect(res.body.version).toEqual(expect.any(String));
  });
});

describe('X-Request-Id', () => {
  test('genera uno si la petición no lo trae', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('reutiliza el que envía el cliente', async () => {
    const res = await request(app).get('/health').set('X-Request-Id', 'abc-123');
    expect(res.headers['x-request-id']).toBe('abc-123');
  });
});

describe('Formato de errores', () => {
  test('una ruta inexistente devuelve 404 NOT_FOUND con requestId', async () => {
    const res = await request(app).get('/no-existe').set('X-Request-Id', 'req-1');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'NOT_FOUND', message: expect.any(String), requestId: 'req-1' });
  });

  test('un prefijo /api/v1 desconocido devuelve 404 con token', async () => {
    const res = await request(app).get('/api/v1/desconocido').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });
});

describe('Enrutado sin servicios configurados', () => {
  test('un prefijo conocido sin URL devuelve 503 con la dependencia', async () => {
    const res = await request(app).get('/api/v1/clubes');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      error: 'SERVICE_UNAVAILABLE',
      details: [{ field: 'dependency', message: 'clubes' }],
    });
    expect(res.body.requestId).toEqual(expect.any(String));
  });

  test('la documentación de un servicio sin URL devuelve 503 con la dependencia', async () => {
    const res = await request(app).get('/api/v1/docs/clubes/');
    expect(res.status).toBe(503);
    expect(res.body.details).toEqual([{ field: 'dependency', message: 'clubes' }]);
  });

  test('la autenticación se aplica antes de enrutar', async () => {
    const res = await request(app).get('/api/v1/reservas');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });
});

describe('GET /metrics', () => {
  test('etiqueta las peticiones proxy por prefijo de servicio', async () => {
    const res = await request(app).get('/metrics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.text).toMatch(/http_requests_total\{method="GET",route="\/api\/v1\/clubes",status="503"\}/);
    expect(res.text).toMatch(/http_requests_total\{method="GET",route="\/health",status="200"\}/);
    expect(res.text).toContain('http_request_duration_seconds');
  });
});
