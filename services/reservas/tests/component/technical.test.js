jest.mock('../../src/events/publisher', () => ({ publicar: jest.fn().mockResolvedValue(true) }));
jest.mock('../../src/clients/space', () => require('../helpers/space').planHolgado());

const request = require('supertest');
const { createApp } = require('../../src/app');
const db = require('../helpers/db');
const { cliente, cuerpo, guardarPistas } = require('../helpers/reservas');

const app = createApp();

beforeAll(db.connect);
afterAll(db.disconnect);

describe('GET /health', () => {
  it('devuelve 200 y status ok si MongoDB está conectado', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'reservas', checks: { mongo: 'ok' } });
    expect(res.body.version).toEqual(expect.any(String));
  });

  it('devuelve 503 y status degraded si MongoDB no está conectado', async () => {
    await db.dropConnection();

    const res = await request(app).get('/health');

    await db.restoreConnection();
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', checks: { mongo: 'down' } });
  });
});

describe('GET /metrics', () => {
  it('expone las métricas HTTP en formato Prometheus con la ruta como etiqueta', async () => {
    await request(app).get('/health');

    const res = await request(app).get('/metrics');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.text).toMatch(/http_requests_total\{method="GET",route="\/health",status="200"\}/);
    expect(res.text).toContain('http_request_duration_seconds_bucket');
  });

  it('un error lleva la misma ruta que un acierto', async () => {
    await guardarPistas();
    const reservas = cliente(app);
    await reservas.crear(cuerpo()); // 201
    await reservas.crear(cuerpo()); // 409
    await reservas.crear({}); // 400
    await reservas.obtener('6751a0c2e4b0a1b2c3d4e6ff'); // 404
    await request(app).get('/api/v1/reservas'); // 401, sin token
    await request(app).get('/no-existe');

    const { text } = await request(app).get('/metrics');

    const peticiones = (method, route, status) => `http_requests_total{method="${method}",route="${route}",status="${status}"} 1`;
    expect(text).toContain(peticiones('POST', '/api/v1/reservas', 201));
    expect(text).toContain(peticiones('POST', '/api/v1/reservas', 409));
    expect(text).toContain(peticiones('POST', '/api/v1/reservas', 400));
    expect(text).toContain(peticiones('GET', '/api/v1/reservas/:id', 404));
    expect(text).toContain(peticiones('GET', '/api/v1/reservas', 401));
    expect(text).toContain('route="unmatched",status="404"');
  });
});

describe('Errores con el formato común', () => {
  it('devuelve 404 NOT_FOUND en una ruta que no existe', async () => {
    const res = await request(app).get('/no-existe');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: 'NOT_FOUND',
      message: 'No existe GET /no-existe',
      details: [],
      requestId: expect.any(String),
    });
  });

  it('devuelve 400 VALIDATION_ERROR si el cuerpo no es un JSON válido', async () => {
    const res = await request(app)
      .post('/health')
      .set('Content-Type', 'application/json')
      .send('{ esto no es json');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });
});

describe('X-Request-Id', () => {
  it('reutiliza el X-Request-Id recibido y lo devuelve en la respuesta y en el error', async () => {
    const res = await request(app).get('/no-existe').set('X-Request-Id', 'abc-123');

    expect(res.headers['x-request-id']).toBe('abc-123');
    expect(res.body.requestId).toBe('abc-123');
  });

  it('genera un X-Request-Id si la petición no lo trae', async () => {
    const res = await request(app).get('/health');

    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});
