const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createApp } = require('../../src/app');
const { newKeyPair, tokenFor } = require('../helpers/auth');

const app = createApp();

// Ruta protegida cualquiera: el middleware se aplica a todo /api/v1/reservas.
// TODO: cambiar a GET /api/v1/reservas cuando exista y se borre el ejemplo.
const RUTA = '/api/v1/reservas/ejemplo';

const expectUnauthorized = (res) => {
  expect(res.status).toBe(401);
  expect(res.body).toMatchObject({ error: 'UNAUTHORIZED', requestId: expect.any(String) });
};

describe('Autenticación con JWT en /api/v1/reservas', () => {
  it('deja pasar un token válido de jugador y expone sus datos en req.user', async () => {
    const res = await request(app).get(RUTA).set('Authorization', `Bearer ${tokenFor('jugador')}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ mensaje: 'Hola, Lucía' });
  });

  it('deja pasar un token válido de admin_club', async () => {
    const res = await request(app).get(RUTA).set('Authorization', `Bearer ${tokenFor('admin_club')}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ mensaje: 'Hola, Carmen' });
  });

  it('devuelve 401 si no hay cabecera Authorization', async () => {
    expectUnauthorized(await request(app).get(RUTA));
  });

  it('devuelve 401 si el esquema no es Bearer', async () => {
    expectUnauthorized(await request(app).get(RUTA).set('Authorization', `Basic ${tokenFor()}`));
  });

  it('devuelve 401 si el token no es un JWT', async () => {
    expectUnauthorized(await request(app).get(RUTA).set('Authorization', 'Bearer no-es-un-jwt'));
  });

  it('devuelve 401 si el token está firmado con otra clave', async () => {
    const token = tokenFor('jugador', {}, { key: newKeyPair().privateKey });

    expectUnauthorized(await request(app).get(RUTA).set('Authorization', `Bearer ${token}`));
  });

  it('devuelve 401 si el token ha caducado', async () => {
    const token = tokenFor('jugador', {}, { expiresIn: -10 });

    expectUnauthorized(await request(app).get(RUTA).set('Authorization', `Bearer ${token}`));
  });

  it('devuelve 401 si el emisor no es Jugadores', async () => {
    const token = tokenFor('jugador', {}, { issuer: 'otro-emisor' });

    expectUnauthorized(await request(app).get(RUTA).set('Authorization', `Bearer ${token}`));
  });

  it('devuelve 401 si el token usa un algoritmo distinto de RS256', async () => {
    // Solo se acepta RS256: un token HS256 (firmado con un secreto compartido) se rechaza.
    const token = jwt.sign({ sub: '6751a0c2e4b0a1b2c3d4e600', rol: 'jugador' }, 'secreto', {
      algorithm: 'HS256',
      issuer: 'padelcloud-jugadores',
    });

    expectUnauthorized(await request(app).get(RUTA).set('Authorization', `Bearer ${token}`));
  });

  it('devuelve 401 si el rol no es jugador ni admin_club', async () => {
    const token = tokenFor('jugador', { rol: 'superadmin' });

    expectUnauthorized(await request(app).get(RUTA).set('Authorization', `Bearer ${token}`));
  });

  it('no pide token en /health', async () => {
    const res = await request(app).get('/health');

    expect(res.status).not.toBe(401);
  });
});
