const request = require('supertest');
const app = require('../../src/app');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');

describe('GET /health con Mongo conectado', () => {
  beforeAll(connectDb, DB_TIMEOUT);
  afterAll(disconnectDb);

  test('devuelve 200 ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'jugadores', checks: { mongo: 'ok' } });
    expect(res.body.version).toEqual(expect.any(String));
  });
});

describe('Endpoints técnicos', () => {
  test('GET /health devuelve 503 degraded si Mongo no está conectado', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', checks: { mongo: 'down' } });
  });

  test('GET /metrics expone las métricas HTTP en formato Prometheus', async () => {
    await request(app).get('/health');
    const res = await request(app).get('/metrics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.text).toMatch(/http_requests_total\{method="GET",route="\/health",status="503"\}/);
    expect(res.text).toContain('http_request_duration_seconds');
  });

  test('una respuesta de error se etiqueta con la ruta completa', async () => {
    await request(app).get('/api/v1/jugadores').expect(401);
    const res = await request(app).get('/metrics');
    expect(res.text).toMatch(/http_requests_total\{method="GET",route="\/api\/v1\/jugadores\/",status="401"\}/);
  });
});

describe('X-Request-Id', () => {
  test('genera uno si la petición no lo trae', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('reutiliza el que envía el gateway', async () => {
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

  test('un cuerpo que no es JSON válido devuelve 400 VALIDATION_ERROR', async () => {
    const res = await request(app).post('/no-existe').set('Content-Type', 'application/json').send('{mal');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  test.each([
    ['un cuerpo demasiado grande', () => request(app).post('/no-existe').send({ nombre: 'a'.repeat(200_000) })],
    ['un charset no admitido', () => request(app).post('/no-existe').set('Content-Type', 'application/json; charset=latin-9').send('{}')],
    ['una URL mal codificada', () => request(app).get('/api/v1/jugadores/%E0%A4%A')],
  ])('%s devuelve 400 VALIDATION_ERROR', async (_caso, enviar) => {
    const res = await enviar();
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });
});
