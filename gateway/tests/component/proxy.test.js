const request = require('supertest');
const { startMockBackend } = require('../helpers/mock-backend');
const { token } = require('../helpers/token');

let app;
let mocks;

const bearer = (claims = {}, options = {}) => `Bearer ${token(claims, options)}`;

beforeAll(async () => {
  mocks = {
    jugadores: await startMockBackend(),
    clubes: await startMockBackend(),
    reservas: await startMockBackend(),
    partidos: await startMockBackend(),
    ranking: await startMockBackend(),
  };
  process.env.JUGADORES_URL = mocks.jugadores.url;
  process.env.CLUBES_URL = mocks.clubes.url;
  process.env.RESERVAS_URL = mocks.reservas.url;
  process.env.PARTIDOS_URL = mocks.partidos.url;
  process.env.RANKING_URL = mocks.ranking.url;
  app = require('../../src/app');
});

afterAll(async () => {
  for (const mock of Object.values(mocks)) await mock.close();
});

describe('enrutado por prefijo', () => {
  test('/api/v1/jugadores llega a Jugadores con el path y la query intactos', async () => {
    const res = await request(app).get('/api/v1/jugadores/123?nivel=3.5').set('Authorization', bearer());
    expect(res.status).toBe(200);
    expect(mocks.jugadores.requests.at(-1)).toMatchObject({
      method: 'GET',
      url: '/api/v1/jugadores/123?nivel=3.5',
    });
  });

  test('/api/v1/auth llega a Jugadores y el cuerpo pasa sin tocar', async () => {
    const body = { email: 'ana@padelcloud.es', password: 'secreta' };
    const res = await request(app).post('/api/v1/auth/login').send(body);
    expect(res.status).toBe(200);
    expect(JSON.parse(mocks.jugadores.requests.at(-1).body)).toEqual(body);
  });

  test('/api/v1/reservas llega a Reservas', async () => {
    const body = { clubId: '6751a0c2e4b0a1b2c3d4e5f6', pistaId: '6751a0c2e4b0a1b2c3d4e5f7' };
    const res = await request(app).post('/api/v1/reservas').set('Authorization', bearer()).send(body);
    expect(res.status).toBe(200);
    expect(JSON.parse(mocks.reservas.requests.at(-1).body)).toEqual(body);
  });

  test('/api/v1/partidos y /api/v1/torneos llegan a Partidos', async () => {
    expect((await request(app).get('/api/v1/partidos').set('Authorization', bearer())).status).toBe(200);
    expect((await request(app).get('/api/v1/torneos').set('Authorization', bearer())).status).toBe(200);
    expect(mocks.partidos.requests).toHaveLength(2);
  });

  test('/api/v1/ranking llega a la Lambda de Ranking sin token', async () => {
    const res = await request(app).get('/api/v1/ranking?ciudad=Sevilla');
    expect(res.status).toBe(200);
    expect(mocks.ranking.requests.at(-1).url).toBe('/api/v1/ranking?ciudad=Sevilla');
  });
});

describe('documentación (/api/v1/docs)', () => {
  test('/api/v1/docs/<servicio>/… llega al /api/v1/docs/… del servicio sin token', async () => {
    const res = await request(app).get('/api/v1/docs/jugadores/openapi.json');
    expect(res.status).toBe(200);
    expect(mocks.jugadores.requests.at(-1)).toMatchObject({ url: '/api/v1/docs/openapi.json', authorization: null });

    await request(app).get('/api/v1/docs/clubes/');
    expect(mocks.clubes.requests.at(-1).url).toBe('/api/v1/docs/');
  });

  test('sin barra final redirige a la página del servicio, no a la del gateway', async () => {
    const res = await request(app).get('/api/v1/docs/reservas');
    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('/api/v1/docs/reservas/');
  });

  test('/api/v1/docs/ sirve Swagger UI con un desplegable de todos los servicios', async () => {
    const page = await request(app).get('/api/v1/docs/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('swagger-ui');

    const init = await request(app).get('/api/v1/docs/swagger-ui-init.js');
    for (const name of ['jugadores', 'clubes', 'reservas', 'partidos', 'ranking']) {
      expect(init.text).toContain(`"url": "/api/v1/docs/${name}/openapi.json"`);
    }
  });

  test('el swagger-ui-init.js de un servicio es el suyo, no el del gateway', async () => {
    await request(app).get('/api/v1/docs/jugadores/swagger-ui-init.js');
    expect(mocks.jugadores.requests.at(-1).url).toBe('/api/v1/docs/swagger-ui-init.js');
  });

  test('/api/v1/docs sin barra redirige a /api/v1/docs/', async () => {
    const res = await request(app).get('/api/v1/docs');
    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('/api/v1/docs/');
  });
});

describe('cabeceras', () => {
  test('reenvía Authorization y X-Request-Id al servicio de destino', async () => {
    const t = bearer({ rol: 'admin_club', clubId: '6751a0c2e4b0a1b2c3d4e5f6' });
    const res = await request(app).get('/api/v1/clubes').set('Authorization', t).set('X-Request-Id', 'req-xyz');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('req-xyz');
    expect(mocks.clubes.requests.at(-1)).toMatchObject({ authorization: t, requestId: 'req-xyz' });
  });

  test('añade la IP del cliente a X-Forwarded-For para el límite de login de Jugadores', async () => {
    await request(app).post('/api/v1/auth/login').send({});
    expect(mocks.jugadores.requests.at(-1).forwardedFor).toMatch(/127\.0\.0\.1$/);

    await request(app).post('/api/v1/auth/login').set('X-Forwarded-For', '203.0.113.7').send({});
    expect(mocks.jugadores.requests.at(-1).forwardedFor).toMatch(/^203\.0\.113\.7,\s*(::ffff:)?127\.0\.0\.1$/);
  });

  test('genera un X-Request-Id para el destino si el cliente no lo envía', async () => {
    await request(app).get('/api/v1/clubes');
    expect(mocks.clubes.requests.at(-1).requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('autenticación antes de enrutar', () => {
  test('una ruta protegida sin token devuelve 401 y no llega al servicio', async () => {
    const before = mocks.reservas.requests.length;
    const res = await request(app).get('/api/v1/reservas');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
    expect(mocks.reservas.requests).toHaveLength(before);
  });

  test('un token caducado no pasa del gateway', async () => {
    const res = await request(app)
      .get('/api/v1/reservas')
      .set('Authorization', bearer({}, { expiresIn: -10 }));
    expect(res.status).toBe(401);
  });
});
