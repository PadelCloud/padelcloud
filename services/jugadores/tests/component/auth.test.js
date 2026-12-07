const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { generateKeyPairSync } = require('node:crypto');
const { requireAuth } = require('../../src/middlewares/auth');
const { errorHandler } = require('../../src/middlewares/errors');
const { signToken, ISSUER } = require('../../src/services/token');

const app = express();
app.get('/protegida', requireAuth, (req, res) => res.json(req.user));
app.use(errorHandler);

const JUGADOR_ID = '6751a0c2e4b0a1b2c3d4e600';
const CLUB_ID = '6751a0c2e4b0a1b2c3d4e5f6';
const get = (token) => request(app).get('/protegida').set('Authorization', `Bearer ${token}`);

describe('signToken', () => {
  test('incluye sub, rol, nombre, iss y caduca en 2 horas', () => {
    const claims = jwt.decode(signToken({ id: JUGADOR_ID, rol: 'jugador', nombre: 'Ana' }));
    expect(claims).toMatchObject({ sub: JUGADOR_ID, rol: 'jugador', nombre: 'Ana', iss: ISSUER });
    expect(claims.exp - claims.iat).toBe(2 * 3600);
  });

  test('solo añade clubId si el rol es admin_club', () => {
    const jugador = jwt.decode(signToken({ id: JUGADOR_ID, rol: 'jugador', clubId: CLUB_ID }));
    const admin = jwt.decode(signToken({ id: JUGADOR_ID, rol: 'admin_club', clubId: CLUB_ID }));
    expect(jugador.clubId).toBeUndefined();
    expect(admin.clubId).toBe(CLUB_ID);
  });
});

describe('requireAuth', () => {
  test('con un token válido deja los claims en req.user', async () => {
    const res = await get(signToken({ id: JUGADOR_ID, rol: 'admin_club', clubId: CLUB_ID, nombre: 'Ana' }));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: JUGADOR_ID, rol: 'admin_club', clubId: CLUB_ID, nombre: 'Ana' });
  });

  test('sin cabecera Authorization devuelve 401 UNAUTHORIZED', async () => {
    const res = await request(app).get('/protegida');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  test('con un esquema que no es Bearer devuelve 401', async () => {
    const res = await request(app).get('/protegida').set('Authorization', 'Basic abc');
    expect(res.status).toBe(401);
  });

  test('con un token mal formado devuelve 401', async () => {
    expect((await get('no-es-un-jwt')).status).toBe(401);
  });

  test('con un token firmado con otra clave devuelve 401', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const token = jwt.sign({ sub: JUGADOR_ID, rol: 'jugador' }, privateKey, { algorithm: 'RS256', issuer: ISSUER });
    expect((await get(token)).status).toBe(401);
  });

  test('con otro emisor devuelve 401', async () => {
    const token = jwt.sign({ sub: JUGADOR_ID, rol: 'jugador' }, process.env.JWT_PRIVATE_KEY, {
      algorithm: 'RS256',
      issuer: 'otro-emisor',
    });
    expect((await get(token)).status).toBe(401);
  });

  test('con un token caducado devuelve 401', async () => {
    const token = jwt.sign({ sub: JUGADOR_ID, rol: 'jugador' }, process.env.JWT_PRIVATE_KEY, {
      algorithm: 'RS256',
      issuer: ISSUER,
      expiresIn: -10,
    });
    expect((await get(token)).status).toBe(401);
  });

  test('rechaza un token HS256 aunque use la clave pública como secreto', async () => {
    const token = jwt.sign({ sub: JUGADOR_ID, rol: 'admin_club' }, 'secreto', { algorithm: 'HS256', issuer: ISSUER });
    expect((await get(token)).status).toBe(401);
  });
});
