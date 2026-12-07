const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { generateKeyPairSync } = require('node:crypto');
const { auth } = require('../../src/middlewares/auth');
const { errorHandler } = require('../../src/middlewares/errors');
const { token, ISSUER } = require('../helpers/token');

const app = express();
app.use(auth);
app.get('/api/v1/protegida', (req, res) => res.json(req.user));
app.use((req, res) => res.status(204).end());
app.use(errorHandler);

const PUBLIC_CALLS = [
  ['post', '/api/v1/auth/login'],
  ['post', '/api/v1/jugadores'],
  ['get', '/api/v1/clubes'],
  ['get', '/api/v1/clubes/6751a0c2e4b0a1b2c3d4e5f6'],
  ['get', '/api/v1/clubes/6751a0c2e4b0a1b2c3d4e5f6/pistas'],
  ['get', '/api/v1/ranking'],
  ['get', '/api/v1/docs'],
  ['get', '/api/v1/docs/jugadores/openapi.json'],
];

describe('rutas públicas (comunicacion.md §5)', () => {
  test.each(PUBLIC_CALLS)('%s %s pasa sin token', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(204);
  });

  test('crear un club exige token', async () => {
    expect((await request(app).post('/api/v1/clubes')).status).toBe(401);
  });

  test('la suscripción de un club exige token', async () => {
    const res = await request(app).get('/api/v1/clubes/6751a0c2e4b0a1b2c3d4e5f6/suscripcion');
    expect(res.status).toBe(401);
  });
});

describe('validación del JWT', () => {
  test('con un token válido deja los claims en req.user', async () => {
    const t = token({ rol: 'admin_club', clubId: '6751a0c2e4b0a1b2c3d4e5f6' });
    const res = await request(app).get('/api/v1/protegida').set('Authorization', `Bearer ${t}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ rol: 'admin_club', clubId: '6751a0c2e4b0a1b2c3d4e5f6' });
  });

  test('sin cabecera Authorization devuelve 401 UNAUTHORIZED', async () => {
    const res = await request(app).get('/api/v1/protegida');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  test('con un esquema que no es Bearer devuelve 401', async () => {
    expect((await request(app).get('/api/v1/protegida').set('Authorization', 'Basic abc')).status).toBe(401);
  });

  test('con un token mal formado devuelve 401', async () => {
    expect((await request(app).get('/api/v1/protegida').set('Authorization', 'Bearer no-es-un-jwt')).status).toBe(401);
  });

  test('con un token firmado con otra clave devuelve 401', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const t = jwt.sign({ sub: 'x', rol: 'jugador' }, privateKey, { algorithm: 'RS256', issuer: ISSUER });
    expect((await request(app).get('/api/v1/protegida').set('Authorization', `Bearer ${t}`)).status).toBe(401);
  });

  test('con otro emisor devuelve 401', async () => {
    const t = token({}, { issuer: 'otro-emisor' });
    expect((await request(app).get('/api/v1/protegida').set('Authorization', `Bearer ${t}`)).status).toBe(401);
  });

  test('con un token caducado devuelve 401', async () => {
    const t = token({}, { expiresIn: -10 });
    expect((await request(app).get('/api/v1/protegida').set('Authorization', `Bearer ${t}`)).status).toBe(401);
  });

  test('rechaza un token HS256 aunque use la clave pública como secreto', async () => {
    const t = jwt.sign({ sub: 'x', rol: 'admin_club' }, process.env.JWT_PUBLIC_KEY, {
      algorithm: 'HS256',
      issuer: ISSUER,
    });
    expect((await request(app).get('/api/v1/protegida').set('Authorization', `Bearer ${t}`)).status).toBe(401);
  });
});
