const request = require('supertest');
const app = require('../../src/app');
const { version } = require('../../package.json');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');

describe('GET /health/live', () => {
  test('devuelve 200 aunque Mongo no esté conectado', async () => {
    const res = await request(app).get('/health/live');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'partidos', version });
  });
});

describe('GET /health', () => {
  test('devuelve 503 degraded si Mongo no está conectado', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', service: 'partidos', checks: { mongo: 'down' } });
  });

  describe('con Mongo conectado', () => {
    beforeAll(connectDb, DB_TIMEOUT);
    afterAll(disconnectDb);

    test('devuelve 200 ok con la versión del servicio', async () => {
      const res = await request(app).get('/health');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok', service: 'partidos', version: expect.any(String), checks: { mongo: 'ok' } });
    });
  });
});

describe('GET /metrics', () => {
  test('expone las métricas HTTP comunes en formato Prometheus', async () => {
    await request(app).get('/health');

    const res = await request(app).get('/metrics');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
    expect(res.text).toMatch(/http_requests_total\{[^}]*method="GET",route="\/health",status="\d{3}"/);
    expect(res.text).toMatch(/http_request_duration_seconds_bucket\{[^}]*route="\/health"/);
  });

  test('expone desde el arranque las métricas propias (T50) para el panel de Grafana', async () => {
    const res = await request(app).get('/metrics');

    for (const dependencia of ['reservas', 'ranking', 'space']) {
      expect(res.text).toContain(`dependencia_llamadas_total{dependencia="${dependencia}",resultado="caida"} `);
      expect(res.text).toContain(`circuito_estado{dependencia="${dependencia}"} 0`);
    }
    expect(res.text).toContain('# TYPE dependencia_duracion_segundos histogram');
    expect(res.text).toContain('torneos_saga_total{resultado="rechazado"} ');
    expect(res.text).toContain('elo_calculos_total{origen="reintento",resultado="pendiente"} ');
  });
});

describe('X-Request-Id', () => {
  test('reutiliza el que llega del gateway', async () => {
    const res = await request(app).get('/health').set('X-Request-Id', 'req-gateway-1');

    expect(res.headers['x-request-id']).toBe('req-gateway-1');
  });

  test('genera un UUID si la petición no lo trae', async () => {
    const res = await request(app).get('/health');

    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
});

describe('Formato de errores (comunicacion.md §4)', () => {
  test('una ruta que no existe devuelve 404 NOT_FOUND con el requestId', async () => {
    const res = await request(app).get('/api/v1/no-existe').set('X-Request-Id', 'req-404');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'NOT_FOUND', message: expect.any(String), requestId: 'req-404' });
  });

  test('un cuerpo que no es JSON válido devuelve 400 VALIDATION_ERROR', async () => {
    const res = await request(app).post('/api/v1/no-existe').set('Content-Type', 'application/json').send('{roto');

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', details: [{ field: 'body' }] });
    expect(res.body.requestId).toEqual(expect.any(String));
  });
});
