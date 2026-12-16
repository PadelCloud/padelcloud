const express = require('express');
const request = require('supertest');
const requestId = require('../../src/middlewares/requestId');
const { errorHandler } = require('../../src/middlewares/errors');
const { authenticate, requireRole, requireClubOwner } = require('../../src/middlewares/auth');
const clubesService = require('../../src/services/clubes');
const Club = require('../../src/models/Club');
const { publicKey, newKeyPair, signToken, tokenJugador, tokenAdmin, bearer, JUGADOR_ID, ADMIN_ID } = require('../helpers/auth');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { expectError } = require('../helpers/errors');
const clubes = require('../helpers/clubes');

// App mínima con los middlewares reales, sin las rutas de clubes: así se prueba cada middleware solo.
const app = express()
  .use(requestId)
  .get('/perfil', authenticate, (req, res) => res.json(req.user))
  .get('/admin', authenticate, requireRole('admin_club'), (req, res) => res.json({ ok: true }))
  .put('/clubes/:id', authenticate, requireClubOwner, (req, res) => res.json({ clubId: req.club?.id }))
  .use(errorHandler);

const REQUEST_ID = 'req-auth';
const get = (path, authorization) => {
  const req = request(app).get(path).set('X-Request-Id', REQUEST_ID);
  return authorization ? req.set('Authorization', authorization) : req;
};
const putClub = (id, token) => {
  const req = request(app).put(`/clubes/${id}`).set('X-Request-Id', REQUEST_ID);
  return token ? req.set('Authorization', bearer(token)) : req;
};

// Formato común y además sin details: los 401 y 403 no explican por qué se rechaza el token.
function expectBareError(res, status, error) {
  expectError(res, status, error);
  expect(res.body).not.toHaveProperty('details');
}

const OTRO_ADMIN_ID = '6751a0c2e4b0a1b2c3d4e6ff';

describe('authenticate', () => {
  test('devuelve 401 UNAUTHORIZED si no hay cabecera Authorization', async () => {
    const res = await get('/perfil');

    expectBareError(res, 401, 'UNAUTHORIZED');
  });

  test.each([
    ['un esquema que no es Bearer', 'Basic dXN1YXJpbzpjbGF2ZQ=='],
    ['Bearer sin token', 'Bearer '],
    ['un token mal formado', 'Bearer abc'],
  ])('devuelve 401 con %s', async (_caso, authorization) => {
    const res = await get('/perfil', authorization);

    expectBareError(res, 401, 'UNAUTHORIZED');
  });

  test('devuelve 401 si el token está firmado con otra clave', async () => {
    const otraClave = newKeyPair().privateKey;
    const token = signToken({ sub: JUGADOR_ID, rol: 'jugador' }, { key: otraClave });

    const res = await get('/perfil', bearer(token));

    expectBareError(res, 401, 'UNAUTHORIZED');
  });

  test('devuelve 401 y dice que ha caducado si el token ha caducado', async () => {
    const token = signToken({ sub: JUGADOR_ID, rol: 'jugador' }, { expiresIn: -60 });

    const res = await get('/perfil', bearer(token));

    expectBareError(res, 401, 'UNAUTHORIZED');
    expect(res.body.message).toMatch(/caducado/);
  });

  test('devuelve 401 si el emisor no es padelcloud-jugadores', async () => {
    const token = signToken({ sub: JUGADOR_ID, rol: 'jugador' }, { issuer: 'otro-emisor' });

    const res = await get('/perfil', bearer(token));

    expectBareError(res, 401, 'UNAUTHORIZED');
  });

  test('devuelve 401 si el token es HS256 firmado con la clave pública como secreto', async () => {
    const token = signToken({ sub: JUGADOR_ID, rol: 'jugador' }, { key: publicKey, algorithm: 'HS256' });

    const res = await get('/perfil', bearer(token));

    expectBareError(res, 401, 'UNAUTHORIZED');
  });

  test('devuelve 401 si el token está firmado con RS512 aunque la clave sea la buena', async () => {
    const token = signToken({ sub: JUGADOR_ID, rol: 'jugador' }, { algorithm: 'RS512' });

    const res = await get('/perfil', bearer(token));

    expectBareError(res, 401, 'UNAUTHORIZED');
  });

  test.each([
    ['sin sub', { rol: 'jugador' }],
    ['sin rol', { sub: JUGADOR_ID }],
    ['con un rol desconocido', { sub: JUGADOR_ID, rol: 'superadmin' }],
    ['con un sub que no es un ObjectId', { sub: 'luis', rol: 'admin_club' }],
  ])('devuelve 401 si el token viene %s', async (_caso, payload) => {
    const res = await get('/perfil', bearer(signToken(payload)));

    expectBareError(res, 401, 'UNAUTHORIZED');
  });

  test('con un token válido deja en req.user el id, el rol y el nombre', async () => {
    const res = await get('/perfil', bearer(tokenJugador()));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: JUGADOR_ID, rol: 'jugador', nombre: 'Luis Gómez' });
  });

  test('con un token de admin_club incluye su clubId en req.user', async () => {
    const clubId = '6751a0c2e4b0a1b2c3d4e5f6';

    const res = await get('/perfil', bearer(tokenAdmin({ clubId })));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: ADMIN_ID, rol: 'admin_club', clubId, nombre: 'Ana López' });
  });
});

describe('requireRole', () => {
  test('devuelve 403 FORBIDDEN si un jugador entra en una ruta de admin_club', async () => {
    const res = await get('/admin', bearer(tokenJugador()));

    expectBareError(res, 403, 'FORBIDDEN');
  });

  test('deja pasar a un admin_club', async () => {
    const res = await get('/admin', bearer(tokenAdmin()));

    expect(res.status).toBe(200);
  });
});

describe('requireClubOwner', () => {
  beforeAll(connectDb, DB_TIMEOUT);
  afterAll(disconnectDb);
  afterEach(async () => {
    jest.restoreAllMocks();
    await Club.deleteMany({});
  });

  const crearClub = (adminId = ADMIN_ID) => clubes.crearClub({ adminId });

  test('deja pasar al admin dueño del club y deja el club en req.club', async () => {
    const club = await crearClub();

    const res = await putClub(club.id, tokenAdmin({ clubId: club.id }));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clubId: club.id });
  });

  test('deja pasar al admin que acaba de crear el club aunque su token aún no tenga clubId', async () => {
    const club = await crearClub();

    const res = await putClub(club.id, tokenAdmin());

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clubId: club.id });
  });

  test('devuelve 403 FORBIDDEN si el club es de otro admin', async () => {
    const club = await crearClub(OTRO_ADMIN_ID);

    const res = await putClub(club.id, tokenAdmin({ clubId: '6751a0c2e4b0a1b2c3d4e5f6' }));

    expectBareError(res, 403, 'FORBIDDEN');
  });

  test('devuelve 403 aunque el token diga que el club es suyo si adminId es otro', async () => {
    const club = await crearClub(OTRO_ADMIN_ID);

    const res = await putClub(club.id, tokenAdmin({ clubId: club.id }));

    expectBareError(res, 403, 'FORBIDDEN');
  });

  test('devuelve 403 FORBIDDEN si un token de jugador tiene el sub del adminId del club', async () => {
    const club = await crearClub(JUGADOR_ID);

    const res = await putClub(club.id, tokenJugador());

    expectBareError(res, 403, 'FORBIDDEN');
  });

  test('devuelve 404 NOT_FOUND si el club no existe', async () => {
    const res = await putClub('6751a0c2e4b0a1b2c3d4e5aa', tokenAdmin());

    expectBareError(res, 404, 'NOT_FOUND');
  });

  test('devuelve 400 INVALID_ID si el id del club está mal formado', async () => {
    const res = await putClub('abc', tokenAdmin());

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'INVALID_ID', details: [{ field: 'id', message: expect.any(String) }] });
  });

  test('devuelve 401 sin token y no llega a buscar el club', async () => {
    const findById = jest.spyOn(clubesService, 'findById');
    const club = await crearClub();

    const res = await putClub(club.id);

    expectBareError(res, 401, 'UNAUTHORIZED');
    expect(findById).not.toHaveBeenCalled();
  });
});
