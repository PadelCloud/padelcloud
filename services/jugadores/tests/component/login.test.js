process.env.TRUST_PROXY = 'loopback';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const Jugador = require('../../src/models/jugador');
const { verifyToken } = require('../../src/services/token');
const { store } = require('../../src/middlewares/loginThrottle');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');

const LOGIN = '/api/v1/auth/login';
const CLUB_ID = '6751a0c2e4b0a1b2c3d4e5f6';

async function registrar(overrides = {}) {
  const res = await request(app)
    .post('/api/v1/jugadores')
    .send({ nombre: 'Ana López', email: 'ana@example.com', password: 'secreta123', nivel: 3.5, ciudad: 'Sevilla', ...overrides });
  expect(res.status).toBe(201);
  return res.body;
}

const login = (body, ip = '203.0.113.1') => request(app).post(LOGIN).set('X-Forwarded-For', ip).send(body);
const fallidos = async (n, ip) => {
  for (let i = 0; i < n; i++) await login({ email: 'ana@example.com', password: 'incorrecta' }, ip);
};

beforeAll(async () => {
  await connectDb();
  await Jugador.init();
}, DB_TIMEOUT);
afterAll(disconnectDb);
afterEach(async () => {
  store.resetAll();
  await Jugador.deleteMany({});
});

describe('POST /api/v1/auth/login', () => {
  test('200 con un JWT RS256 de 2 horas con sub, rol y nombre', async () => {
    const ana = await registrar();

    const res = await login({ email: 'ana@example.com', password: 'secreta123' });

    expect(res.status).toBe(200);
    expect(jwt.decode(res.body.token, { complete: true }).header.alg).toBe('RS256');
    const claims = verifyToken(res.body.token);
    expect(claims).toMatchObject({ sub: ana.id, rol: 'jugador', nombre: 'Ana López', iss: 'padelcloud-jugadores' });
    expect(claims.exp - claims.iat).toBe(7200);
    expect(claims).not.toHaveProperty('clubId');
  });

  test('el email no distingue mayúsculas ni espacios', async () => {
    await registrar();
    const res = await login({ email: '  ANA@Example.com ', password: 'secreta123' });
    expect(res.status).toBe(200);
  });

  test('el token de un admin_club lleva el clubId de su club', async () => {
    const admin = await registrar({ rol: 'admin_club' });
    await Jugador.updateOne({ _id: admin.id }, { clubId: CLUB_ID });

    const res = await login({ email: 'ana@example.com', password: 'secreta123' });

    expect(verifyToken(res.body.token)).toMatchObject({ rol: 'admin_club', clubId: CLUB_ID });
  });

  test('el token de un admin_club sin club todavía no lleva clubId', async () => {
    await registrar({ rol: 'admin_club' });
    const res = await login({ email: 'ana@example.com', password: 'secreta123' });
    expect(verifyToken(res.body.token)).not.toHaveProperty('clubId');
  });

  test('el token sirve para las rutas protegidas', async () => {
    const ana = await registrar();
    const { body } = await login({ email: 'ana@example.com', password: 'secreta123' });

    const res = await request(app).get(`/api/v1/jugadores/${ana.id}`).set('Authorization', `Bearer ${body.token}`);

    expect(res.status).toBe(200);
    expect(res.body.email).toBe('ana@example.com');
  });

  test('401 INVALID_CREDENTIALS con la contraseña incorrecta', async () => {
    await registrar();
    const res = await login({ email: 'ana@example.com', password: 'incorrecta' });

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'INVALID_CREDENTIALS', requestId: expect.any(String) });
    expect(res.body).not.toHaveProperty('token');
  });

  test('401 con la misma respuesta si el email no existe', async () => {
    await registrar();
    const malaClave = await login({ email: 'ana@example.com', password: 'incorrecta' });
    const sinCuenta = await login({ email: 'nadie@example.com', password: 'incorrecta' });

    expect(sinCuenta.status).toBe(401);
    expect(sinCuenta.body.message).toBe(malaClave.body.message);
  });

  test.each([
    ['sin cuerpo', undefined, ['email', 'password']],
    ['sin contraseña', { email: 'ana@example.com' }, ['password']],
    ['email vacío', { email: '  ', password: 'secreta123' }, ['email']],
    ['tipos no textuales', { email: { $ne: null }, password: 123 }, ['email', 'password']],
  ])('400 VALIDATION_ERROR %s', async (_caso, body, fields) => {
    const res = await login(body);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.details.map((d) => d.field)).toEqual(fields);
  });
});

describe('POST /api/v1/auth/refresh', () => {
  const REFRESH = '/api/v1/auth/refresh';
  const tokenDe = async (email = 'ana@example.com') => (await login({ email, password: 'secreta123' })).body.token;

  test('200 con un token nuevo que recoge el nombre cambiado después del login', async () => {
    const ana = await registrar();
    const token = await tokenDe();
    await Jugador.updateOne({ _id: ana.id }, { nombre: 'Ana María' });

    const res = await request(app).post(REFRESH).set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(verifyToken(res.body.token)).toMatchObject({ sub: ana.id, nombre: 'Ana María', rol: 'jugador' });
  });

  test('recoge el clubId asignado a un admin_club después del login', async () => {
    const gestor = await registrar({ rol: 'admin_club' });
    const token = await tokenDe();
    await Jugador.updateOne({ _id: gestor.id }, { clubId: CLUB_ID });

    const res = await request(app).post(REFRESH).set('Authorization', `Bearer ${token}`);

    expect(verifyToken(res.body.token)).toMatchObject({ rol: 'admin_club', clubId: CLUB_ID });
  });

  test('401 sin token', async () => {
    const res = await request(app).post(REFRESH);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  test('401 si la cuenta ya no existe', async () => {
    await registrar();
    const token = await tokenDe();
    await Jugador.deleteMany({});

    const res = await request(app).post(REFRESH).set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'UNAUTHORIZED', message: 'La cuenta ya no existe' });
  });
});

describe('Límite de intentos de login', () => {
  test('429 al sexto intento fallido en un minuto desde la misma IP', async () => {
    await registrar();
    await fallidos(5, '203.0.113.1');

    const res = await login({ email: 'ana@example.com', password: 'secreta123' }, '203.0.113.1');

    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ error: 'TOO_MANY_REQUESTS', requestId: expect.any(String) });
    expect(res.body.message).toMatch(/vuelve a intentarlo en \d+ s/);
    expect(res.headers).toMatchObject({ 'ratelimit-limit': '5', 'ratelimit-remaining': '0' });
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  test('los intentos correctos no cuentan', async () => {
    await registrar();
    for (let i = 0; i < 6; i++) {
      expect((await login({ email: 'ana@example.com', password: 'secreta123' })).status).toBe(200);
    }
  });

  test('cada IP tiene su cupo', async () => {
    await registrar();
    await fallidos(5, '203.0.113.1');

    const otraIp = await login({ email: 'ana@example.com', password: 'secreta123' }, '203.0.113.2');
    expect(otraIp.status).toBe(200);
  });

  test('no se puede saltar el límite falseando X-Forwarded-For', async () => {
    await registrar();
    await fallidos(5, '203.0.113.1');

    const res = await login({ email: 'ana@example.com', password: 'secreta123' }, '198.51.100.9, 203.0.113.1');
    expect(res.status).toBe(429);
  });
});
