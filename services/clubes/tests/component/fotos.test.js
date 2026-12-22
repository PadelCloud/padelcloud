// Fotos del club en R2 (B8): alta con URL prefirmada, límite maxFotos del plan, consulta y borrado.
jest.mock('../../src/clients/space');
jest.mock('../../src/clients/s3', () => ({
  clubPrefix: (clubId) => `clubes/${clubId}/`,
  publicUrl: (key) => `https://bucket.test/${key}`,
  createUploadUrl: jest.fn(),
  deleteObject: jest.fn(),
  deleteAllFromClub: jest.fn(),
}));
jest.mock('../../src/events/broker', () => ({ getChannel: jest.fn(() => null) }));

const request = require('supertest');
const app = require('../../src/app');
const space = require('../../src/clients/space');
const s3 = require('../../src/clients/s3');
const AppError = require('../../src/errors/AppError');
const Club = require('../../src/models/Club');
const { tokenAdmin, tokenJugador, bearer } = require('../helpers/auth');
const { crearClub } = require('../helpers/clubes');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { expectError, spaceDown } = require('../helpers/errors');

const REQUEST_ID = 'req-fotos';
const OTRO_ADMIN_ID = '6751a0c2e4b0a1b2c3d4e6ff';
const NO_EXISTE = '6751a0c2e4b0a1b2c3d4e5aa';
const UPLOAD_URL = 'https://bucket.test/subida-firmada';
const FOTO = { contentType: 'image/jpeg', tamano: 250_000, nombre: 'Pista central.jpg' };
const MB = 1024 * 1024;

const s3Down = () => new AppError(503, 'SERVICE_UNAVAILABLE', 'R2 no responde', [{ field: 'dependency', message: 'r2' }]);

const withAuth = (req, token) => (token ? req.set('Authorization', bearer(token)) : req);
const base = (clubId) => `/api/v1/clubes/${clubId}/fotos`;

const api = {
  list: (clubId) => request(app).get(base(clubId)),
  get: (clubId, fotoId) => request(app).get(`${base(clubId)}/${fotoId}`),
  create: (clubId, body, token = tokenAdmin()) =>
    withAuth(request(app).post(base(clubId)).set('X-Request-Id', REQUEST_ID), token).send(body),
  remove: (clubId, fotoId, token = tokenAdmin()) =>
    withAuth(request(app).delete(`${base(clubId)}/${fotoId}`).set('X-Request-Id', REQUEST_ID), token),
};

const allowFotos = (limit) => space.getLimit.mockResolvedValue({ limit, used: null });

async function createFoto(clubId, body = FOTO) {
  const res = await api.create(clubId, body);
  expect(res.status).toBe(201);
  return res.body;
}

const fotosGuardadas = async (clubId) => (await Club.findById(clubId).lean()).fotos;

beforeAll(connectDb, DB_TIMEOUT);
afterAll(disconnectDb);
beforeEach(() => {
  allowFotos(3);
  s3.createUploadUrl.mockResolvedValue(UPLOAD_URL);
  s3.deleteObject.mockResolvedValue();
});
afterEach(async () => {
  jest.resetAllMocks();
  jest.restoreAllMocks();
  await Club.deleteMany({});
});

describe('POST /api/v1/clubes/{id}/fotos', () => {
  test('responde 201 con la URL de subida y la pública, y apunta la foto en el club', async () => {
    const club = await crearClub();

    const res = await api.create(club.id, FOTO);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.stringMatching(/^[0-9a-f]{24}$/), url: expect.any(String), nombre: FOTO.nombre, uploadUrl: UPLOAD_URL });
    expect(res.headers.location).toBe(`/api/v1/clubes/${club.id}/fotos/${res.body.id}`);
    const key = `clubes/${club.id}/${res.body.id}.jpg`;
    expect(res.body.url).toBe(`https://bucket.test/${key}`);
    expect(await fotosGuardadas(club.id)).toEqual([expect.objectContaining({ url: res.body.url, key, nombre: FOTO.nombre })]);
  });

  test('firma la subida con el tipo y el tamaño declarados, y la extensión según el tipo', async () => {
    const club = await crearClub();

    const { id } = await createFoto(club.id, { contentType: 'image/webp', tamano: 1234 });

    expect(s3.createUploadUrl).toHaveBeenCalledWith({ key: `clubes/${club.id}/${id}.webp`, contentType: 'image/webp', size: 1234 });
  });

  test('el nombre es opcional', async () => {
    const club = await crearClub();

    const res = await api.create(club.id, { contentType: 'image/png', tamano: 10 });

    expect(res.status).toBe(201);
    expect(res.body.nombre).toBeUndefined();
  });

  test.each([
    ['falta contentType', { tamano: 10 }, 'contentType'],
    ['contentType no es una imagen admitida', { ...FOTO, contentType: 'image/gif' }, 'contentType'],
    ['contentType no es un texto', { ...FOTO, contentType: 7 }, 'contentType'],
    ['falta tamano', { contentType: 'image/jpeg' }, 'tamano'],
    ['tamano no es un entero', { ...FOTO, tamano: '250000' }, 'tamano'],
    ['tamano es 0', { ...FOTO, tamano: 0 }, 'tamano'],
    ['pasa de 5 MB', { ...FOTO, tamano: 5 * MB + 1 }, 'tamano'],
    ['nombre no es un texto', { ...FOTO, nombre: 3 }, 'nombre'],
    ['nombre es demasiado largo', { ...FOTO, nombre: 'x'.repeat(201) }, 'nombre'],
  ])('400 VALIDATION_ERROR si %s, sin preguntar a SPACE', async (_caso, body, field) => {
    const club = await crearClub();

    const res = await api.create(club.id, body);

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(res.body.details).toEqual([{ field, message: expect.any(String) }]);
    expect(space.getLimit).not.toHaveBeenCalled();
    expect(await fotosGuardadas(club.id)).toEqual([]);
  });

  test('admite justo 5 MB', async () => {
    const club = await crearClub();

    expect((await api.create(club.id, { ...FOTO, tamano: 5 * MB })).status).toBe(201);
  });

  test('403 PLAN_LIMIT_EXCEEDED con el uso y el límite si el club ya tiene todas las fotos de su plan (cuarta en Básico)', async () => {
    const club = await crearClub();
    for (let i = 0; i < 3; i += 1) await createFoto(club.id);

    const res = await api.create(club.id, FOTO);

    expectError(res, 403, 'PLAN_LIMIT_EXCEEDED', [{ field: 'maxFotos', message: '3/3' }]);
    expect(await fotosGuardadas(club.id)).toHaveLength(3);
    expect(space.getLimit).toHaveBeenLastCalledWith(club.id, 'maxFotos', { requestId: REQUEST_ID });
  });

  test('con un plan mayor deja subir más fotos', async () => {
    allowFotos(10);
    const club = await crearClub();
    for (let i = 0; i < 3; i += 1) await createFoto(club.id);

    expect((await api.create(club.id, FOTO)).status).toBe(201);
  });

  test('503 si SPACE no responde: no firma ni guarda nada', async () => {
    space.getLimit.mockRejectedValue(spaceDown());
    const club = await crearClub();

    expectError(await api.create(club.id, FOTO), 503, 'SERVICE_UNAVAILABLE');
    expect(s3.createUploadUrl).not.toHaveBeenCalled();
    expect(await fotosGuardadas(club.id)).toEqual([]);
  });

  test('401 UNAUTHORIZED sin token', async () => {
    const club = await crearClub();

    expectError(await api.create(club.id, FOTO, null), 401, 'UNAUTHORIZED');
  });

  test('403 FORBIDDEN si es un jugador', async () => {
    const club = await crearClub();

    expectError(await api.create(club.id, FOTO, tokenJugador()), 403, 'FORBIDDEN');
  });

  test('403 FORBIDDEN si el club es de otro admin, y no guarda nada', async () => {
    const club = await crearClub({ adminId: OTRO_ADMIN_ID });

    expectError(await api.create(club.id, FOTO), 403, 'FORBIDDEN');
    expect(await fotosGuardadas(club.id)).toEqual([]);
  });

  test('404 si el club no existe', async () => {
    expectError(await api.create(NO_EXISTE, FOTO), 404, 'NOT_FOUND');
  });

  test('una edición del club a la vez no pierde la foto', async () => {
    const club = await crearClub();
    const { findById } = Club;
    jest.spyOn(Club, 'findById').mockImplementationOnce(async (...args) => {
      const leido = await findById.apply(Club, args);
      const otro = await findById.apply(Club, args);
      otro.nombre = 'Nombre cambiado';
      await otro.save();
      return leido;
    });

    expect((await api.create(club.id, FOTO)).status).toBe(201);
    const guardado = await Club.findById(club.id).lean();
    expect(guardado.nombre).toBe('Nombre cambiado');
    expect(guardado.fotos).toHaveLength(1);
  });
});

describe('GET /api/v1/clubes/{id}/fotos[/{fotoId}]', () => {
  test('lista las fotos del club sin autenticación y sin la clave interna del objeto', async () => {
    const club = await crearClub();
    const foto = await createFoto(club.id);

    const res = await api.list(club.id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: foto.id, url: foto.url, nombre: FOTO.nombre }]);
  });

  test('las fotos salen también en la ficha del club', async () => {
    const club = await crearClub();
    const foto = await createFoto(club.id);
    space.getContract.mockResolvedValue({ plan: 'basico', addOns: {} });
    space.evaluateFeature.mockResolvedValue({ allowed: false });

    const res = await request(app).get(`/api/v1/clubes/${club.id}`);

    expect(res.body.fotos).toEqual([{ id: foto.id, url: foto.url, nombre: FOTO.nombre }]);
  });

  test('devuelve una foto por su id', async () => {
    const club = await crearClub();
    const foto = await createFoto(club.id);

    const res = await api.get(club.id, foto.id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: foto.id, url: foto.url, nombre: FOTO.nombre });
  });

  test('404 si la foto no existe', async () => {
    const club = await crearClub();

    const res = await api.get(club.id, NO_EXISTE);

    expectError(res, 404, 'NOT_FOUND');
    expect(res.body.message).toBe('La foto no existe');
  });

  test('400 INVALID_ID si el id de la foto no es válido', async () => {
    const club = await crearClub();

    expectError(await api.get(club.id, 'no-es-un-id'), 400, 'INVALID_ID', [{ field: 'fotoId', message: expect.any(String) }]);
  });

  test('404 si el club no existe', async () => {
    expectError(await api.list(NO_EXISTE), 404, 'NOT_FOUND');
  });
});

describe('caché del listado de clubes (A6)', () => {
  const fotosEnListado = async (clubId) => (await request(app).get('/api/v1/clubes')).body.find((c) => c.id === clubId).fotos;

  beforeEach(() => {
    space.getContract.mockResolvedValue({ plan: 'basico', addOns: {} });
    space.evaluateFeature.mockResolvedValue({ allowed: false });
  });

  test('una foto nueva sale en el listado sin esperar a que caduque la caché', async () => {
    const club = await crearClub();
    expect(await fotosEnListado(club.id)).toEqual([]);

    const foto = await createFoto(club.id);

    expect(await fotosEnListado(club.id)).toEqual([expect.objectContaining({ id: foto.id })]);
  });

  test('una foto borrada desaparece del listado sin esperar a que caduque la caché', async () => {
    const club = await crearClub();
    const foto = await createFoto(club.id);
    expect(await fotosEnListado(club.id)).toHaveLength(1);

    await api.remove(club.id, foto.id);

    expect(await fotosEnListado(club.id)).toEqual([]);
  });
});

describe('DELETE /api/v1/clubes/{id}/fotos/{fotoId}', () => {
  test('borra el objeto de R2 y la foto del club, y responde 204', async () => {
    const club = await crearClub();
    const foto = await createFoto(club.id);
    const otra = await createFoto(club.id);

    const res = await api.remove(club.id, foto.id);

    expect(res.status).toBe(204);
    expect(s3.deleteObject).toHaveBeenCalledWith(`clubes/${club.id}/${foto.id}.jpg`, { requestId: REQUEST_ID });
    expect((await fotosGuardadas(club.id)).map((f) => String(f._id))).toEqual([otra.id]);
    expectError(await api.get(club.id, foto.id), 404, 'NOT_FOUND');
  });

  test('después de borrar, vuelve a caber una foto en el plan', async () => {
    const club = await crearClub();
    const fotos = [await createFoto(club.id), await createFoto(club.id), await createFoto(club.id)];
    await api.remove(club.id, fotos[0].id);

    expect((await api.create(club.id, FOTO)).status).toBe(201);
  });

  test('404 si la foto no existe, sin llamar a R2', async () => {
    const club = await crearClub();

    expectError(await api.remove(club.id, NO_EXISTE), 404, 'NOT_FOUND');
    expect(s3.deleteObject).not.toHaveBeenCalled();
  });

  test('404 si la foto es de otro club', async () => {
    const club = await crearClub({ adminId: OTRO_ADMIN_ID });
    const ajena = (await Club.findByIdAndUpdate(club.id, { $push: { fotos: { url: 'u', key: 'k' } } }, { returnDocument: 'after' })).fotos[0];
    const mio = await crearClub();

    expectError(await api.remove(mio.id, ajena.id), 404, 'NOT_FOUND');
  });

  test('503 si R2 no responde: la foto sigue en el club y el borrado se puede repetir', async () => {
    const club = await crearClub();
    const foto = await createFoto(club.id);
    s3.deleteObject.mockRejectedValueOnce(s3Down());

    expectError(await api.remove(club.id, foto.id), 503, 'SERVICE_UNAVAILABLE', [{ field: 'dependency', message: 'r2' }]);
    expect(await fotosGuardadas(club.id)).toHaveLength(1);

    expect((await api.remove(club.id, foto.id)).status).toBe(204);
  });

  test('403 FORBIDDEN si el club es de otro admin', async () => {
    const club = await crearClub({ adminId: OTRO_ADMIN_ID });
    const foto = (await Club.findByIdAndUpdate(club.id, { $push: { fotos: { url: 'u', key: 'k' } } }, { returnDocument: 'after' })).fotos[0];

    expectError(await api.remove(club.id, foto.id), 403, 'FORBIDDEN');
    expect(s3.deleteObject).not.toHaveBeenCalled();
  });

  test('401 UNAUTHORIZED sin token', async () => {
    const club = await crearClub();
    const foto = await createFoto(club.id);

    expectError(await api.remove(club.id, foto.id, null), 401, 'UNAUTHORIZED');
  });

  test('con dos DELETE a la vez, uno da 204 y el otro 404', async () => {
    const club = await crearClub();
    const foto = await createFoto(club.id);

    const statuses = (await Promise.all([api.remove(club.id, foto.id), api.remove(club.id, foto.id)])).map((r) => r.status);

    expect(statuses.sort()).toEqual([204, 404]);
  });
});
