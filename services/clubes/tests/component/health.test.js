const request = require('supertest');
const app = require('../../src/app');
const broker = require('../../src/events/broker');
const { version } = require('../../package.json');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');

jest.mock('../../src/events/broker');

describe('GET /health/live', () => {
  test('devuelve 200 aunque fallen Mongo y RabbitMQ', async () => {
    broker.isConnected.mockReturnValue(false);

    const res = await request(app).get('/health/live');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'clubes', version });
  });
});

describe('GET /health', () => {
  test('devuelve 503 degraded si Mongo no está conectado', async () => {
    broker.isConnected.mockReturnValue(true);

    const res = await request(app).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', service: 'clubes', checks: { mongo: 'down', rabbitmq: 'ok' } });
  });

  describe('con Mongo conectado', () => {
    beforeAll(connectDb, DB_TIMEOUT);
    afterAll(disconnectDb);

    test('devuelve 200 ok con la versión del servicio si todo responde', async () => {
      broker.isConnected.mockReturnValue(true);

      const res = await request(app).get('/health');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok', service: 'clubes', version, checks: { mongo: 'ok', rabbitmq: 'ok' } });
    });

    test('devuelve 503 degraded si RabbitMQ no está conectado', async () => {
      broker.isConnected.mockReturnValue(false);

      const res = await request(app).get('/health');

      expect(res.status).toBe(503);
      expect(res.body).toEqual({ status: 'degraded', service: 'clubes', version, checks: { mongo: 'ok', rabbitmq: 'down' } });
    });
  });
});
