// Pistas de un club (B4): CRUD, límite maxPistas del plan y eventos pista.* (comunicacion.md §7.3 y §8).
jest.mock('../../src/clients/space');
jest.mock('../../src/events/broker', () => ({ getChannel: jest.fn(() => null) }));

const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../../src/app');
const space = require('../../src/clients/space');
const relay = require('../../src/events/relay');
const Club = require('../../src/models/Club');
const OutboxEvent = require('../../src/models/OutboxEvent');
const Pista = require('../../src/models/Pista');
const { tokenAdmin, tokenJugador, bearer, ADMIN_ID } = require('../helpers/auth');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { expectError, spaceDown } = require('../helpers/errors');

const REQUEST_ID = 'req-pistas';
const OTRO_ADMIN_ID = '6751a0c2e4b0a1b2c3d4e6ff';
const TERCER_ADMIN_ID = '6751a0c2e4b0a1b2c3d4e6fe';
const NO_EXISTE = '6751a0c2e4b0a1b2c3d4e5aa';
const GEO = { lat: 37.38, lng: -5.97 };
const HORARIO = [
  { dias: [1, 2, 3, 4, 5], apertura: '08:00', cierre: '23:00' },
  { dias: [6, 7], apertura: '09:00', cierre: '14:00' },
];
// Lo que cada pista lleva de su club: Reservas lo guarda en su PistaMV.
const DEL_CLUB = { geo: GEO, horario: HORARIO };
const OTRO_SITIO = { geo: { lat: 40.42, lng: -3.7 }, horario: [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '07:00', cierre: '22:00' }] };
const PISTA = { nombre: 'Pista 1', tipo: 'cristal', exterior: true, precioHora: 16 };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// El club se guarda directamente en la colección, sin pasar por el modelo Club: estos tests solo
// necesitan el dueño, el geo y el horario, y así pueden crear clubes sin geo ni horario, como los antiguos.
// Cada admin tiene un solo club (índice único de A4): los otros clubes de un test son de otros admins.
async function createClub({ adminId = ADMIN_ID, geo = GEO, horario = HORARIO } = {}) {
  const { insertedId } = await Club.collection.insertOne({ adminId: new mongoose.Types.ObjectId(adminId), geo, horario });
  return insertedId.toString();
}

const clubFilter = (clubId) => ({ _id: new mongoose.Types.ObjectId(clubId) });

// Otra petición cambia la ubicación y el horario del club (PUT del club, A4).
const moveClub = (clubId, cambio = OTRO_SITIO) => Club.collection.updateOne(clubFilter(clubId), { $set: cambio });

// Otra petición hace algo (recibe la pista) justo antes de que se guarde la pista.
function beforePistaSave(meanwhile) {
  const { save } = Pista.prototype;
  jest.spyOn(Pista.prototype, 'save').mockImplementationOnce(async function savedAfterMeanwhile(...args) {
    await meanwhile(this);
    return save.apply(this, args);
  });
}

const withAuth = (req, token) => (token ? req.set('Authorization', bearer(token)) : req);
const base = (clubId) => `/api/v1/clubes/${clubId}/pistas`;

const api = {
  list: (clubId, query = '') => request(app).get(`${base(clubId)}${query}`).set('X-Request-Id', REQUEST_ID),
  get: (clubId, pistaId) => request(app).get(`${base(clubId)}/${pistaId}`).set('X-Request-Id', REQUEST_ID),
  create: (clubId, body, token = tokenAdmin()) =>
    withAuth(request(app).post(base(clubId)).set('X-Request-Id', REQUEST_ID), token).send(body),
  replace: (clubId, pistaId, body, token = tokenAdmin()) =>
    withAuth(request(app).put(`${base(clubId)}/${pistaId}`).set('X-Request-Id', REQUEST_ID), token).send(body),
  remove: (clubId, pistaId, token = tokenAdmin()) =>
    withAuth(request(app).delete(`${base(clubId)}/${pistaId}`).set('X-Request-Id', REQUEST_ID), token),
};

const tokenOtroAdmin = () => tokenAdmin({ sub: OTRO_ADMIN_ID });

async function createPista(clubId, body = PISTA, token = tokenAdmin()) {
  const res = await api.create(clubId, body, token);
  expect(res.status).toBe(201);
  return res.body;
}

const events = async (type) => (await OutboxEvent.find({ type }).sort({ _id: 1 }).lean()).map((e) => e.data);
const allowPistas = (limit) => space.getLimit.mockResolvedValue({ limit, used: null });

// El 404 propio, no el de una ruta que no existe.
const expectNoClub = (res) => expect(res.body).toMatchObject({ error: 'NOT_FOUND', message: 'El club no existe' });
const expectNoPista = (res) => expect(res.body).toMatchObject({ error: 'NOT_FOUND', message: 'La pista no existe' });

const fields = (res) => res.body.details.map((d) => d.field).sort();

beforeAll(connectDb, DB_TIMEOUT);
afterAll(disconnectDb);

beforeEach(async () => {
  jest.clearAllMocks();
  allowPistas(Infinity);
  // Los índices únicos tienen que existir antes del primer alta de cada test.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
});

afterEach(() => {
  relay.stop();
  jest.restoreAllMocks();
});

describe('POST /clubes/{id}/pistas', () => {
  test('crea la pista: 201 con Location, la pista con el geo y el horario del club y el evento pista.creada', async () => {
    const clubId = await createClub();

    const res = await api.create(clubId, PISTA);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{24}$/),
      clubId,
      ...PISTA,
      ...DEL_CLUB,
      creadoEn: expect.stringMatching(ISO_DATE),
      actualizadoEn: expect.stringMatching(ISO_DATE),
    });
    expect(res.headers.location).toBe(`/api/v1/clubes/${clubId}/pistas/${res.body.id}`);
    expect(await events('pista.creada')).toEqual([{ pistaId: res.body.id, clubId, ...PISTA, ...DEL_CLUB }]);
  });

  test('si el club se borra mientras se guarda la pista, la publica con el geo y el horario que tenía', async () => {
    const clubId = await createClub();
    beforePistaSave(() => Club.collection.deleteOne(clubFilter(clubId)));

    const res = await api.create(clubId, PISTA);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject(DEL_CLUB);
    expect(await events('pista.creada')).toEqual([{ pistaId: res.body.id, clubId, ...PISTA, ...DEL_CLUB }]);
  });

  test('publica la pista con el geo y el horario que tiene el club al guardarla, aunque cambien mientras tanto', async () => {
    const clubId = await createClub();
    beforePistaSave(() => moveClub(clubId));

    const res = await api.create(clubId, PISTA);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject(OTRO_SITIO);
    expect(await events('pista.creada')).toEqual([{ pistaId: res.body.id, clubId, ...PISTA, ...OTRO_SITIO }]);
  });

  test('comprueba maxPistas en SPACE con el club de la ruta y reenvía el X-Request-Id', async () => {
    const clubId = await createClub();

    await api.create(clubId, PISTA);

    expect(space.getLimit).toHaveBeenCalledWith(clubId, 'maxPistas', { requestId: REQUEST_ID });
  });

  test('recorta el nombre e ignora id, clubId y fechas del cuerpo', async () => {
    const clubId = await createClub();
    const body = { ...PISTA, nombre: '  Central  ', id: NO_EXISTE, clubId: NO_EXISTE, creadoEn: '2020-01-01T00:00:00Z' };

    const res = await api.create(clubId, body);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ nombre: 'Central', clubId });
    expect(res.body.id).not.toBe(NO_EXISTE);
    expect(res.body.creadoEn).not.toBe('2020-01-01T00:00:00.000Z');
  });

  test('devuelve 400 con un tipo inválido y un precio negativo, sin llamar a SPACE ni publicar', async () => {
    const clubId = await createClub();

    const res = await api.create(clubId, { ...PISTA, tipo: 'hierba', precioHora: -5 });

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(fields(res)).toEqual(['precioHora', 'tipo']);
    expect(space.getLimit).not.toHaveBeenCalled();
    expect(await events('pista.creada')).toEqual([]);
  });

  test.each([
    ['un nombre vacío', { nombre: '   ' }, 'nombre'],
    ['un nombre de más de 50 caracteres', { nombre: 'x'.repeat(51) }, 'nombre'],
    ['exterior como texto', { exterior: 'true' }, 'exterior'],
    ['un precio con más de 2 decimales', { precioHora: 16.555 }, 'precioHora'],
    ['un precio de más de 1000 €', { precioHora: 1000.01 }, 'precioHora'],
    ['un precio como texto', { precioHora: '16' }, 'precioHora'],
  ])('devuelve 400 con %s', async (_, change, field) => {
    const clubId = await createClub();

    const res = await api.create(clubId, { ...PISTA, ...change });

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(fields(res)).toEqual([field]);
  });

  test('devuelve 400 con todos los campos que faltan', async () => {
    const clubId = await createClub();

    const res = await api.create(clubId, {});

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(fields(res)).toEqual(['exterior', 'nombre', 'precioHora', 'tipo']);
  });

  test('devuelve 401 sin token', async () => {
    const clubId = await createClub();

    expectError(await api.create(clubId, PISTA, null), 401, 'UNAUTHORIZED');
  });

  test('devuelve 403 FORBIDDEN si lo intenta un jugador', async () => {
    const clubId = await createClub();

    expectError(await api.create(clubId, PISTA, tokenJugador()), 403, 'FORBIDDEN');
  });

  test('devuelve 403 FORBIDDEN en un club de otro admin', async () => {
    const clubId = await createClub({ adminId: OTRO_ADMIN_ID });

    expectError(await api.create(clubId, PISTA), 403, 'FORBIDDEN');
    expect(await events('pista.creada')).toEqual([]);
  });

  test('devuelve 404 si el club no existe', async () => {
    const res = await api.create(NO_EXISTE, PISTA);

    expectError(res, 404, 'NOT_FOUND');
    expectNoClub(res);
  });

  test('devuelve 409 CONFLICT si el club ya tiene una pista con ese nombre, sin distinguir mayúsculas', async () => {
    const clubId = await createClub();
    await createPista(clubId);

    const res = await api.create(clubId, { ...PISTA, nombre: 'PISTA 1' });

    expectError(res, 409, 'CONFLICT', [{ field: 'nombre', message: expect.any(String) }]);
    expect(await events('pista.creada')).toHaveLength(1);
  });

  test('deja repetir el nombre de una pista de otro club', async () => {
    const otroClub = await createClub({ adminId: OTRO_ADMIN_ID });
    const clubId = await createClub();
    await createPista(otroClub, PISTA, tokenOtroAdmin());

    expect((await api.create(clubId, PISTA)).status).toBe(201);
  });

  test('devuelve 403 PLAN_LIMIT_EXCEEDED al crear la tercera pista en Básico', async () => {
    const clubId = await createClub();
    await createPista(clubId, { ...PISTA, nombre: 'Pista 1' });
    await createPista(clubId, { ...PISTA, nombre: 'Pista 2' });
    allowPistas(2);

    const res = await api.create(clubId, { ...PISTA, nombre: 'Pista 3' });

    expectError(res, 403, 'PLAN_LIMIT_EXCEEDED', [{ field: 'maxPistas', message: '2/2' }]);
    expect((await api.list(clubId)).body).toHaveLength(2);
  });

  test('con un packPistas (límite 4 en Básico) deja crear la tercera', async () => {
    const clubId = await createClub();
    await createPista(clubId, { ...PISTA, nombre: 'Pista 1' });
    await createPista(clubId, { ...PISTA, nombre: 'Pista 2' });
    allowPistas(4);

    expect((await api.create(clubId, { ...PISTA, nombre: 'Pista 3' })).status).toBe(201);
  });

  test('devuelve 503 si SPACE no responde y no crea la pista', async () => {
    const clubId = await createClub();
    space.getLimit.mockRejectedValue(spaceDown());

    const res = await api.create(clubId, PISTA);

    expectError(res, 503, 'SERVICE_UNAVAILABLE', [{ field: 'dependency', message: 'space' }]);
    expect((await api.list(clubId)).body).toEqual([]);
    expect(await events('pista.creada')).toEqual([]);
  });
});

describe('GET /clubes/{id}/pistas', () => {
  test('lista sin token las pistas del club por nombre, en orden numérico, con X-Total-Count', async () => {
    const clubId = await createClub();
    const otroClub = await createClub({ adminId: OTRO_ADMIN_ID });
    for (const nombre of ['Pista 10', 'Pista 2', 'Central']) await createPista(clubId, { ...PISTA, nombre });
    await createPista(otroClub, { ...PISTA, nombre: 'Ajena' }, tokenOtroAdmin());

    const res = await api.list(clubId);

    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('3');
    expect(res.body.map((p) => p.nombre)).toEqual(['Central', 'Pista 2', 'Pista 10']);
    expect(res.body[0]).toEqual({ id: expect.any(String), clubId, ...PISTA, nombre: 'Central', ...DEL_CLUB, creadoEn: expect.any(String), actualizadoEn: expect.any(String) });
  });

  test('pagina con limit y offset; X-Total-Count sigue siendo el total', async () => {
    const clubId = await createClub();
    for (const nombre of ['Pista 1', 'Pista 2', 'Pista 3']) await createPista(clubId, { ...PISTA, nombre });

    const res = await api.list(clubId, '?limit=1&offset=1');

    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('3');
    expect(res.body.map((p) => p.nombre)).toEqual(['Pista 2']);
  });

  test.each([['?limit=101'], ['?limit=0'], ['?limit=abc'], ['?offset=-1']])('devuelve 400 con %s', async (query) => {
    const clubId = await createClub();

    const res = await api.list(clubId, query);

    expectError(res, 400, 'VALIDATION_ERROR');
  });

  test('devuelve un array vacío si el club no tiene pistas', async () => {
    const clubId = await createClub();

    const res = await api.list(clubId);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(res.headers['x-total-count']).toBe('0');
  });

  test('devuelve 404 si el club no existe y 400 INVALID_ID si el id está mal formado', async () => {
    const res = await api.list(NO_EXISTE);
    expectError(res, 404, 'NOT_FOUND');
    expectNoClub(res);
    expectError(await api.list('no-es-un-id'), 400, 'INVALID_ID');
  });
});

describe('GET /clubes/{id}/pistas/{pistaId}', () => {
  test('devuelve sin token la pista con el geo y el horario del club, como la pide Reservas', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);

    const res = await api.get(clubId, pista.id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(pista);
    expect(res.body).toMatchObject({ id: pista.id, clubId, ...PISTA, ...DEL_CLUB });
  });

  test('devuelve geo null y horario vacío si el club se guardó sin ellos (antes de que A4 los exigiera)', async () => {
    const { insertedId } = await Club.collection.insertOne({ adminId: new mongoose.Types.ObjectId(ADMIN_ID) });
    const pista = await createPista(insertedId.toString());

    const res = await api.get(insertedId.toString(), pista.id);

    expect(res.body).toMatchObject({ geo: null, horario: [] });
  });

  test('devuelve 404 si la pista es de otro club', async () => {
    const clubId = await createClub();
    const otroClub = await createClub({ adminId: OTRO_ADMIN_ID });
    const pista = await createPista(otroClub, PISTA, tokenOtroAdmin());

    const res = await api.get(clubId, pista.id);

    expectError(res, 404, 'NOT_FOUND');
    expectNoPista(res);
  });

  test('devuelve 404 si la pista no existe', async () => {
    const clubId = await createClub();

    const res = await api.get(clubId, NO_EXISTE);

    expectError(res, 404, 'NOT_FOUND');
    expectNoPista(res);
  });

  test('devuelve 400 INVALID_ID con el campo pistaId si el id de la pista está mal formado', async () => {
    const clubId = await createClub();

    expectError(await api.get(clubId, 'no-es-un-id'), 400, 'INVALID_ID', [{ field: 'pistaId', message: expect.any(String) }]);
  });
});

describe('PUT /clubes/{id}/pistas/{pistaId}', () => {
  const CAMBIO = { nombre: 'Central', tipo: 'muro', exterior: false, precioHora: 22.5 };

  test('reemplaza la pista, ignora id y clubId del cuerpo y publica pista.actualizada', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);

    const res = await api.replace(clubId, pista.id, { ...CAMBIO, id: NO_EXISTE, clubId: NO_EXISTE });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...pista, ...CAMBIO, actualizadoEn: expect.stringMatching(ISO_DATE) });
    expect((await api.get(clubId, pista.id)).body).toEqual(res.body);
    expect(await events('pista.actualizada')).toEqual([{ pistaId: pista.id, clubId, ...CAMBIO, ...DEL_CLUB }]);
  });

  test('publica la edición con el geo y el horario que tiene el club al guardarla, aunque cambien mientras tanto', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);
    beforePistaSave(() => moveClub(clubId));

    const res = await api.replace(clubId, pista.id, CAMBIO);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject(OTRO_SITIO);
    expect(await events('pista.actualizada')).toEqual([{ pistaId: pista.id, clubId, ...CAMBIO, ...OTRO_SITIO }]);
  });

  test('no comprueba el límite del plan: editar no crea pistas', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);
    space.getLimit.mockClear();

    await api.replace(clubId, pista.id, CAMBIO);

    expect(space.getLimit).not.toHaveBeenCalled();
  });

  test('deja guardar la pista con su mismo nombre', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);

    expect((await api.replace(clubId, pista.id, { ...PISTA, precioHora: 18 })).status).toBe(200);
  });

  test('devuelve 400 si falta un campo: PUT reemplaza el recurso completo', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);
    const sinPrecio = { nombre: CAMBIO.nombre, tipo: CAMBIO.tipo, exterior: CAMBIO.exterior };

    const res = await api.replace(clubId, pista.id, sinPrecio);

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(fields(res)).toEqual(['precioHora']);
  });

  test('devuelve 409 CONFLICT si se renombra como otra pista del club', async () => {
    const clubId = await createClub();
    await createPista(clubId, { ...PISTA, nombre: 'Central' });
    const pista = await createPista(clubId);

    expectError(await api.replace(clubId, pista.id, CAMBIO), 409, 'CONFLICT');
  });

  test('devuelve 401 sin token y 403 en un club de otro admin', async () => {
    const clubId = await createClub({ adminId: OTRO_ADMIN_ID });

    expectError(await api.replace(clubId, NO_EXISTE, CAMBIO, null), 401, 'UNAUTHORIZED');
    expectError(await api.replace(clubId, NO_EXISTE, CAMBIO), 403, 'FORBIDDEN');
  });

  test('devuelve 404 si la pista es de otro club', async () => {
    const clubId = await createClub();
    const otroClub = await createClub({ adminId: OTRO_ADMIN_ID });
    const pista = await createPista(otroClub, PISTA, tokenOtroAdmin());

    const res = await api.replace(clubId, pista.id, CAMBIO);

    expectError(res, 404, 'NOT_FOUND');
    expectNoPista(res);
  });

  test('devuelve 400 INVALID_ID con el campo pistaId si el id de la pista está mal formado', async () => {
    const clubId = await createClub();

    expectError(await api.replace(clubId, 'no-es-un-id', CAMBIO), 400, 'INVALID_ID', [{ field: 'pistaId', message: expect.any(String) }]);
  });

  test('devuelve 404 si otra petición borra la pista mientras se edita', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);
    beforePistaSave((saving) => Pista.deleteOne({ _id: saving._id }));

    const res = await api.replace(clubId, pista.id, CAMBIO);

    expectError(res, 404, 'NOT_FOUND');
    expectNoPista(res);
  });
});

describe('DELETE /clubes/{id}/pistas/{pistaId}', () => {
  test('borra la pista: 204, un GET posterior da 404 y publica pista.eliminada', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);

    const res = await api.remove(clubId, pista.id);

    expect(res.status).toBe(204);
    expect(res.body).toEqual({});
    expectError(await api.get(clubId, pista.id), 404, 'NOT_FOUND');
    expect(await events('pista.eliminada')).toEqual([{ pistaId: pista.id, clubId }]);
  });

  test('devuelve 404 si la pista no existe, sin publicar', async () => {
    const clubId = await createClub();

    const res = await api.remove(clubId, NO_EXISTE);

    expectError(res, 404, 'NOT_FOUND');
    expectNoPista(res);
    expect(await events('pista.eliminada')).toEqual([]);
  });

  // En la API, la otra petición habría publicado el suyo: este sale repetido y Reservas tiene que admitirlo.
  test('devuelve 404 si otra petición borra la pista después de leerla, con su pista.eliminada ya guardado', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);
    const { findOne } = Pista;
    jest.spyOn(Pista, 'findOne').mockImplementationOnce(async (...args) => {
      const leida = await findOne.apply(Pista, args);
      await Pista.deleteOne({ _id: leida._id });
      return leida;
    });

    const res = await api.remove(clubId, pista.id);

    expectError(res, 404, 'NOT_FOUND');
    expectNoPista(res);
    expect(await events('pista.eliminada')).toEqual([{ pistaId: pista.id, clubId }]);
  });

  test('con dos DELETE a la vez (doble clic) uno da 204, el otro 404 y los eventos son de esa pista', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);

    const results = await Promise.all([api.remove(clubId, pista.id), api.remove(clubId, pista.id)]);

    expect(results.map((res) => res.status).sort()).toEqual([204, 404]);
    const eliminadas = await events('pista.eliminada');
    expect(eliminadas.length).toBeGreaterThanOrEqual(1);
    eliminadas.forEach((data) => expect(data).toEqual({ pistaId: pista.id, clubId }));
  });

  test('si Mongo no puede guardar el pista.eliminada, no borra la pista y repetir el DELETE la borra y publica', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);
    jest.spyOn(OutboxEvent, 'fromEvent').mockRejectedValueOnce(new Error('Mongo caído'));

    expectError(await api.remove(clubId, pista.id), 500, 'INTERNAL_ERROR');
    expect((await api.get(clubId, pista.id)).status).toBe(200);

    expect((await api.remove(clubId, pista.id)).status).toBe(204);
    expect(await events('pista.eliminada')).toEqual([{ pistaId: pista.id, clubId }]);
  });

  test('si Mongo falla al borrar después de guardar el pista.eliminada, da 500, la pista sigue y el reintento la borra', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);
    jest.spyOn(Pista, 'deleteOne').mockRejectedValueOnce(new Error('Mongo caído'));

    expectError(await api.remove(clubId, pista.id), 500, 'INTERNAL_ERROR');
    expect((await api.get(clubId, pista.id)).status).toBe(200);
    expect(await events('pista.eliminada')).toEqual([{ pistaId: pista.id, clubId }]);

    expect((await api.remove(clubId, pista.id)).status).toBe(204);
    expect(await events('pista.eliminada')).toEqual([
      { pistaId: pista.id, clubId },
      { pistaId: pista.id, clubId },
    ]);
  });

  test('devuelve 400 INVALID_ID con el campo pistaId si el id de la pista está mal formado', async () => {
    const clubId = await createClub();

    expectError(await api.remove(clubId, 'no-es-un-id'), 400, 'INVALID_ID', [{ field: 'pistaId', message: expect.any(String) }]);
  });

  test('devuelve 401 sin token y 403 en un club de otro admin, sin borrar la pista', async () => {
    const clubId = await createClub({ adminId: OTRO_ADMIN_ID });
    await Pista.create({ clubId, ...PISTA });
    const [pista] = (await api.list(clubId)).body;

    expectError(await api.remove(clubId, pista.id, null), 401, 'UNAUTHORIZED');
    expectError(await api.remove(clubId, pista.id), 403, 'FORBIDDEN');
    expect((await api.get(clubId, pista.id)).status).toBe(200);
  });

  test('devuelve 403 si lo intenta un jugador y no borra la pista', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);

    expectError(await api.remove(clubId, pista.id, tokenJugador()), 403, 'FORBIDDEN');
    expect((await api.get(clubId, pista.id)).status).toBe(200);
  });
});

// Funciones del servicio que usa Miguel en la baja (A7) y al cambiar la dirección del club (A4/A5).
describe('servicio de pistas', () => {
  const pistasService = () => require('../../src/services/pistas');

  test('deleteAllOfClub borra las pistas del club y publica un pista.eliminada por cada una', async () => {
    const clubId = await createClub();
    const otroClub = await createClub({ adminId: OTRO_ADMIN_ID });
    const p1 = await createPista(clubId, { ...PISTA, nombre: 'Pista 1' });
    const p2 = await createPista(clubId, { ...PISTA, nombre: 'Pista 2' });
    const ajena = await createPista(otroClub, PISTA, tokenOtroAdmin());

    await pistasService().deleteAllOfClub(await Club.findById(clubId));

    expect((await api.list(clubId)).body).toEqual([]);
    expect((await api.get(otroClub, ajena.id)).status).toBe(200);
    expect(await events('pista.eliminada')).toEqual([
      { pistaId: p1.id, clubId },
      { pistaId: p2.id, clubId },
    ]);
  });

  test('si Mongo no puede guardar un pista.eliminada a mitad de deleteAllOfClub, repetirlo publica el de cada pista', async () => {
    const clubId = await createClub();
    const p1 = await createPista(clubId, { ...PISTA, nombre: 'Pista 1' });
    const p2 = await createPista(clubId, { ...PISTA, nombre: 'Pista 2' });
    const { fromEvent } = OutboxEvent;
    jest.spyOn(OutboxEvent, 'fromEvent')
      .mockImplementationOnce((event) => fromEvent.call(OutboxEvent, event))
      .mockRejectedValueOnce(new Error('Mongo caído'));
    const club = await Club.findById(clubId);

    await expect(pistasService().deleteAllOfClub(club)).rejects.toThrow('Mongo caído');
    expect(await Pista.findById(p1.id)).toBeNull();
    expect(await Pista.findById(p2.id)).not.toBeNull();
    await pistasService().deleteAllOfClub(club);

    expect((await api.list(clubId)).body).toEqual([]);
    expect(await events('pista.eliminada')).toEqual([
      { pistaId: p1.id, clubId },
      { pistaId: p2.id, clubId },
    ]);
  });

  test('resumenPistas devuelve por club el total, las exteriores y el precio más bajo, con ceros si no tiene', async () => {
    const clubId = await createClub();
    const otroClub = await createClub({ adminId: OTRO_ADMIN_ID });
    const sinPistas = await createClub({ adminId: TERCER_ADMIN_ID });
    await createPista(clubId, { ...PISTA, nombre: 'Pista 1', exterior: true, precioHora: 16 });
    await createPista(clubId, { ...PISTA, nombre: 'Pista 2', exterior: false, precioHora: 12.5 });
    await createPista(clubId, { ...PISTA, nombre: 'Pista 3', exterior: true, precioHora: 20 });
    await createPista(otroClub, { ...PISTA, exterior: false, precioHora: 30 }, tokenOtroAdmin());

    const resumen = await pistasService().resumenPistas([clubId, new mongoose.Types.ObjectId(otroClub), sinPistas]);

    expect(resumen).toEqual({
      [clubId]: { total: 3, exteriores: 2, precioDesde: 12.5 },
      [otroClub]: { total: 1, exteriores: 0, precioDesde: 30 },
      [sinPistas]: { total: 0, exteriores: 0, precioDesde: null },
    });
  });

  test('resumenPistas sin clubes devuelve un objeto vacío', async () => {
    await expect(pistasService().resumenPistas([])).resolves.toEqual({});
  });

  test('republishAllOfClub publica pista.actualizada de cada pista con el geo y el horario actuales del club', async () => {
    const clubId = await createClub();
    const pista = await createPista(clubId);
    await moveClub(clubId);

    await pistasService().republishAllOfClub(await Club.findById(clubId));

    expect(await events('pista.actualizada')).toEqual([{ pistaId: pista.id, clubId, ...PISTA, ...OTRO_SITIO }]);
  });
});
