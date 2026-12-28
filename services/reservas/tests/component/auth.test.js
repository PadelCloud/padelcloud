const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createApp } = require('../../src/app');
const { newKeyPair, tokenFor } = require('../helpers/auth');
const db = require('../helpers/db');

const app = createApp();

beforeAll(db.connect);
afterAll(db.disconnect);

// Ruta protegida cualquiera (el middleware se aplica a todo /api/v1/reservas): borrar una
// reserva que no existe. Si la autenticación deja pasar, la respuesta es 404, no 401.
const RUTA = '/api/v1/reservas/6751a0c2e4b0a1b2c3d4e6ff';

const expectUnauthorized = (res) => {
  expect(res.status).toBe(401);
  expect(res.body).toMatchObject({ error: 'UNAUTHORIZED', requestId: expect.any(String) });
};

describe('Autenticación con JWT en /api/v1/reservas', () => {
  it.each(['jugador', 'admin_club'])('deja pasar un token válido de %s', async (rol) => {
    const res = await request(app).delete(RUTA).set('Authorization', `Bearer ${tokenFor(rol)}`);

    expect(res.status).toBe(404);
  });

  it('devuelve 401 si no hay cabecera Authorization', async () => {
    expectUnauthorized(await request(app).delete(RUTA));
  });

  it('devuelve 401 si el esquema no es Bearer', async () => {
    expectUnauthorized(await request(app).delete(RUTA).set('Authorization', `Basic ${tokenFor()}`));
  });

  it('devuelve 401 si el token no es un JWT', async () => {
    expectUnauthorized(await request(app).delete(RUTA).set('Authorization', 'Bearer no-es-un-jwt'));
  });

  it('devuelve 401 si el token está firmado con otra clave', async () => {
    const token = tokenFor('jugador', {}, { key: newKeyPair().privateKey });

    expectUnauthorized(await request(app).delete(RUTA).set('Authorization', `Bearer ${token}`));
  });

  it('devuelve 401 si el token ha caducado', async () => {
    const token = tokenFor('jugador', {}, { expiresIn: -10 });

    expectUnauthorized(await request(app).delete(RUTA).set('Authorization', `Bearer ${token}`));
  });

  it('devuelve 401 si el emisor no es Jugadores', async () => {
    const token = tokenFor('jugador', {}, { issuer: 'otro-emisor' });

    expectUnauthorized(await request(app).delete(RUTA).set('Authorization', `Bearer ${token}`));
  });

  it('devuelve 401 si el token usa un algoritmo distinto de RS256', async () => {
    // Solo se acepta RS256: un token HS256 (firmado con un secreto compartido) se rechaza.
    const token = jwt.sign({ sub: '6751a0c2e4b0a1b2c3d4e600', rol: 'jugador' }, 'secreto', {
      algorithm: 'HS256',
      issuer: 'padelcloud-jugadores',
    });

    expectUnauthorized(await request(app).delete(RUTA).set('Authorization', `Bearer ${token}`));
  });

  it('devuelve 401 si el rol no es jugador ni admin_club', async () => {
    const token = tokenFor('jugador', { rol: 'superadmin' });

    expectUnauthorized(await request(app).delete(RUTA).set('Authorization', `Bearer ${token}`));
  });

  it('no pide token en /health', async () => {
    const res = await request(app).get('/health');

    expect(res.status).not.toBe(401);
  });
});
