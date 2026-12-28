const request = require('supertest');
const { startMockBackend } = require('../helpers/mock-backend');
const { token } = require('../helpers/token');

const DEAD = 'http://127.0.0.1:1';

let app;
let hangMock;
let slowMock;

beforeAll(async () => {
  hangMock = await startMockBackend({ hang: true });
  slowMock = await startMockBackend({ delayMs: 3500 });
  process.env.JUGADORES_URL = DEAD;
  process.env.CLUBES_URL = DEAD;
  process.env.RESERVAS_URL = hangMock.url;
  process.env.PARTIDOS_URL = slowMock.url;
  process.env.RANKING_URL = DEAD;
  app = require('../../src/app');
});

afterAll(async () => {
  await hangMock.close();
  await slowMock.close();
});

describe('el servicio de destino no responde', () => {
  test('conexión rechazada: 503 SERVICE_UNAVAILABLE con la dependencia', async () => {
    const res = await request(app).get('/api/v1/clubes');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      error: 'SERVICE_UNAVAILABLE',
      details: [{ field: 'dependency', message: 'clubes' }],
    });
    expect(res.body.requestId).toEqual(expect.any(String));
  });

  test('el ranking caído se informa como dependencia ranking', async () => {
    const res = await request(app).get('/api/v1/ranking');
    expect(res.status).toBe(503);
    expect(res.body.details[0].message).toBe('ranking');
  });

  test(
    'destino que no contesta: 503 al vencer el timeout del proxy',
    async () => {
      const res = await request(app).get('/api/v1/reservas').set('Authorization', `Bearer ${token()}`);
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ error: 'SERVICE_UNAVAILABLE', details: [{ message: 'reservas' }] });
    },
    15_000
  );

  test.each([
    ['post', '/api/v1/torneos'],
    ['put', '/api/v1/partidos/1'],
  ])(
    'partidos puede tardar más de 3 s: %s %s devuelve su respuesta',
    async (method, path) => {
      const res = await request(app)[method](path).set('Authorization', `Bearer ${token()}`).send({});
      expect(res.status).toBe(200);
      expect(res.body.url).toBe(path);
    },
    15_000
  );
});
