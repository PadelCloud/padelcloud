const request = require('supertest');
const { startMockBackend } = require('../helpers/mock-backend');
const { token } = require('../helpers/token');

const DEAD = 'http://127.0.0.1:1';

let app;
let hangMock;

beforeAll(async () => {
  hangMock = await startMockBackend({ hang: true });
  process.env.JUGADORES_URL = DEAD;
  process.env.CLUBES_URL = DEAD;
  process.env.RESERVAS_URL = hangMock.url;
  process.env.PARTIDOS_URL = DEAD;
  process.env.RANKING_URL = DEAD;
  app = require('../../src/app');
});

afterAll(async () => {
  await hangMock.close();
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
});
