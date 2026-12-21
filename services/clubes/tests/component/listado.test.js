// GET /api/v1/clubes (A6): ?cerca=, ?q=, paginación, destacado y caché del listado.
jest.mock('../../src/events/broker', () => ({ getChannel: jest.fn(() => null) }));
jest.mock('../../src/clients/space');
jest.mock('../../src/clients/s3');

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../src/app');
const Club = require('../../src/models/Club');
const Pista = require('../../src/models/Pista');
const OutboxEvent = require('../../src/models/OutboxEvent');
const relay = require('../../src/events/relay');
const geocoding = require('../../src/clients/geocoding');
const space = require('../../src/clients/space');
const { invalidateClubesCache } = require('../../src/cache/clubes');
const { tokenAdmin, bearer, ADMIN_ID } = require('../helpers/auth');
const { datosClub, SEVILLA } = require('../helpers/clubes');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { expectError, spaceDown } = require('../helpers/errors');

const REQUEST_ID = 'req-listado';
// Distancias aproximadas desde SEVILLA (centro): Nervión ~1,2 km, Triana ~1,7 km, Dos Hermanas ~13 km, Madrid ~390 km.
const NERVION = { lat: 37.3836, lng: -5.9733 };
const TRIANA = { lat: 37.3826, lng: -6.0026 };
const DOS_HERMANAS = { lat: 37.2829, lng: -5.9209 };
const MADRID = { lat: 40.4168, lng: -3.7038 };
const CERCA = `${SEVILLA.lat},${SEVILLA.lng}`;

const listar = (query = '') => request(app).get(`/api/v1/clubes${query}`).set('X-Request-Id', REQUEST_ID);
const nombres = (res) => res.body.map((club) => club.nombre);

// Cada club con su propio admin (un club por admin) y sin pasar por la API.
const nuevoAdmin = () => new mongoose.Types.ObjectId();
const crearClub = (nombre, geo, overrides = {}) =>
  Club.create({ ...datosClub({ nombre }), adminId: nuevoAdmin(), geo, ...overrides });

// Plan de cada club en SPACE (mockeado): Básico si no se dice otro. destacadoCercania solo en Premium.
let planes;
function mockPlanes() {
  space.getContract.mockImplementation(async (clubId) => ({ plan: planes[clubId] ?? 'basico', addOns: { packPistas: 0, packReservas: 0 } }));
  space.evaluateFeature.mockImplementation(async (clubId) => ({ allowed: (planes[clubId] ?? 'basico') === 'premium' }));
}
const premium = (club) => {
  planes[club.id] = 'premium';
};

beforeAll(connectDb, DB_TIMEOUT);
afterAll(disconnectDb);
beforeEach(() => {
  planes = {};
  mockPlanes();
  jest.spyOn(geocoding, 'geocode').mockResolvedValue({ ...SEVILLA });
});
afterEach(async () => {
  invalidateClubesCache();
  jest.resetAllMocks();
  jest.restoreAllMocks();
  await relay.stop();
  await Promise.all([Club.deleteMany({}), Pista.deleteMany({}), OutboxEvent.deleteMany({})]);
});

describe('GET /api/v1/clubes sin filtros', () => {
  test('lista sin token todos los clubes por nombre, en orden numérico, con X-Total-Count', async () => {
    await crearClub('Club 10', NERVION);
    await crearClub('Club 2', TRIANA);
    await crearClub('Pádel Aljarafe', MADRID);

    const res = await listar();

    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('3');
    expect(nombres(res)).toEqual(['Club 2', 'Club 10', 'Pádel Aljarafe']);
  });

  test('cada club trae plan, destacado y resumen de pistas, sin distanciaKm ni campos internos', async () => {
    const club = await crearClub('Club Pádel Nervión', NERVION);
    premium(club);
    await Pista.create([
      { clubId: club._id, nombre: 'Pista 1', tipo: 'cristal', exterior: true, precioHora: 16 },
      { clubId: club._id, nombre: 'Pista 2', tipo: 'muro', exterior: false, precioHora: 12.5 },
    ]);

    const res = await listar();

    expect(res.body).toEqual([
      expect.objectContaining({
        id: club.id,
        nombre: 'Club Pádel Nervión',
        geo: NERVION,
        plan: 'premium',
        destacado: true,
        resumenPistas: { total: 2, exteriores: 1, precioDesde: 12.5 },
      }),
    ]);
    for (const campo of ['distanciaKm', 'ubicacion', '_id', '__v']) expect(res.body[0]).not.toHaveProperty(campo);
  });

  test('sin ?cerca= no adelanta a los clubes Premium', async () => {
    await crearClub('Aljarafe Pádel', TRIANA);
    premium(await crearClub('Zona Pádel', NERVION));

    const res = await listar();

    expect(nombres(res)).toEqual(['Aljarafe Pádel', 'Zona Pádel']);
    expect(res.body.map((club) => club.destacado)).toEqual([false, true]);
  });

  test('sin clubes responde una lista vacía con X-Total-Count 0', async () => {
    const res = await listar();

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(res.headers['x-total-count']).toBe('0');
  });
});

describe('GET /api/v1/clubes?cerca=lat,lng', () => {
  test('ordena por distancia y añade distanciaKm con 2 decimales', async () => {
    await crearClub('Pádel Madrid', MADRID);
    await crearClub('Pádel Triana', TRIANA);
    await crearClub('Club Pádel Nervión', NERVION);

    const res = await listar(`?cerca=${CERCA}`);

    expect(res.status).toBe(200);
    expect(nombres(res)).toEqual(['Club Pádel Nervión', 'Pádel Triana', 'Pádel Madrid']);
    const [nervion, triana, madrid] = res.body.map((club) => club.distanciaKm);
    expect(nervion).toBeCloseTo(1.2, 0);
    expect(triana).toBeCloseTo(1.7, 0);
    expect(madrid).toBeGreaterThan(350);
    for (const km of [nervion, triana, madrid]) expect(Math.round(km * 100) / 100).toBe(km);
  });

  test('admite espacios después de la coma', async () => {
    await crearClub('Club Pádel Nervión', NERVION);

    const res = await listar(`?cerca=${SEVILLA.lat},%20${SEVILLA.lng}`);

    expect(res.status).toBe(200);
    expect(res.body[0].distanciaKm).toBeCloseTo(1.2, 0);
  });

  test('un club Premium lejano sale antes que un Básico cercano y lleva destacado: true', async () => {
    await crearClub('Club Pádel Nervión', NERVION);
    premium(await crearClub('Pádel Dos Hermanas', DOS_HERMANAS));

    const res = await listar(`?cerca=${CERCA}`);

    expect(nombres(res)).toEqual(['Pádel Dos Hermanas', 'Club Pádel Nervión']);
    expect(res.body.map((club) => club.destacado)).toEqual([true, false]);
  });

  test('los Premium van por distancia entre ellos, y los demás también', async () => {
    premium(await crearClub('Premium lejos', MADRID));
    premium(await crearClub('Premium cerca', TRIANA));
    await crearClub('Básico lejos', DOS_HERMANAS);
    await crearClub('Básico cerca', NERVION);

    const res = await listar(`?cerca=${CERCA}`);

    expect(nombres(res)).toEqual(['Premium cerca', 'Premium lejos', 'Básico cerca', 'Básico lejos']);
  });

  test('el destacado se aplica a todo el listado y después se pagina', async () => {
    await crearClub('Club Pádel Nervión', NERVION);
    await crearClub('Pádel Triana', TRIANA);
    premium(await crearClub('Pádel Madrid', MADRID));

    const primera = await listar(`?cerca=${CERCA}&limit=1`);
    const segunda = await listar(`?cerca=${CERCA}&limit=2&offset=1`);

    expect(nombres(primera)).toEqual(['Pádel Madrid']);
    expect(nombres(segunda)).toEqual(['Club Pádel Nervión', 'Pádel Triana']);
    expect(primera.headers['x-total-count']).toBe('3');
    expect(segunda.headers['x-total-count']).toBe('3');
  });

  test('si SPACE no responde, ordena solo por distancia, sin plan ni destacado', async () => {
    premium(await crearClub('Pádel Madrid', MADRID));
    await crearClub('Club Pádel Nervión', NERVION);
    space.getContract.mockRejectedValue(spaceDown());
    space.evaluateFeature.mockRejectedValue(spaceDown());

    const res = await listar(`?cerca=${CERCA}`);

    expect(res.status).toBe(200);
    expect(nombres(res)).toEqual(['Club Pádel Nervión', 'Pádel Madrid']);
    expect(res.body.map(({ plan, destacado }) => ({ plan, destacado }))).toEqual([
      { plan: null, destacado: false },
      { plan: null, destacado: false },
    ]);
  });

  test('dos clubes en el mismo sitio salen siempre en el mismo orden (por id), también al paginar', async () => {
    // Se guarda primero el de id mayor: sin desempate, $geoNear los devuelve en orden de inserción.
    const [idMenor, idMayor] = [new mongoose.Types.ObjectId('6751a0c2e4b0a1b2c3d4e001'), new mongoose.Types.ObjectId('6751a0c2e4b0a1b2c3d4e002')];
    await crearClub('Club B', NERVION, { _id: idMayor });
    await crearClub('Club A', NERVION, { _id: idMenor });

    const primera = await listar(`?cerca=${CERCA}&limit=1`);
    const segunda = await listar(`?cerca=${CERCA}&limit=1&offset=1`);

    expect([...primera.body, ...segunda.body].map((club) => club.id)).toEqual([String(idMenor), String(idMayor)]);
  });

  test('reenvía el X-Request-Id a SPACE', async () => {
    const club = await crearClub('Club Pádel Nervión', NERVION);

    await listar(`?cerca=${CERCA}`);

    expect(space.evaluateFeature).toHaveBeenCalledWith(club.id, 'destacadoCercania', { requestId: REQUEST_ID });
    expect(space.getContract).toHaveBeenCalledWith(club.id, { requestId: REQUEST_ID });
  });

  test.each([
    ['no son números', 'abc'],
    ['falta la longitud', '37.38'],
    ['falta un número tras la coma', '37.38,'],
    ['sobran números', '37.38,-5.98,1'],
    ['la latitud pasa de 90', '91,0'],
    ['la latitud baja de -90', '-90.5,0'],
    ['la longitud pasa de 180', '0,181'],
    ['está vacío', ''],
  ])('devuelve 400 VALIDATION_ERROR en cerca si %s', async (_caso, cerca) => {
    const res = await listar(`?cerca=${encodeURIComponent(cerca)}`);

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(res.body.details).toEqual([{ field: 'cerca', message: expect.any(String) }]);
  });

  test('devuelve 400 VALIDATION_ERROR si cerca viene repetido', async () => {
    const res = await listar(`?cerca=${CERCA}&cerca=${CERCA}`);

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(res.body.details).toEqual([{ field: 'cerca', message: expect.any(String) }]);
  });
});

describe('GET /api/v1/clubes?q=', () => {
  beforeEach(async () => {
    await crearClub('Club Pádel Nervión', NERVION, { direccion: 'Avenida de Eduardo Dato 22, Sevilla' });
    await crearClub('Pádel Triana', TRIANA, { direccion: 'Calle Betis 41, Sevilla' });
    await crearClub('Indoor Madrid', MADRID, { direccion: 'Calle de Alcalá 100, Madrid' });
  });

  test.each([
    ['por nombre sin distinguir mayúsculas ni acentos', 'NERVION', ['Club Pádel Nervión']],
    ['por nombre con acentos que el club no lleva', 'triána', ['Pádel Triana']],
    ['por una parte del nombre', 'padel', ['Club Pádel Nervión', 'Pádel Triana']],
    ['por dirección', 'eduardo dato', ['Club Pádel Nervión']],
    ['por dirección sin acentos', 'ALCALA', ['Indoor Madrid']],
    ['y no encuentra nada si no coincide', 'Valencia', []],
  ])('busca %s', async (_caso, q, esperados) => {
    const res = await listar(`?q=${encodeURIComponent(q)}`);

    expect(res.status).toBe(200);
    expect(nombres(res)).toEqual(esperados);
    expect(res.headers['x-total-count']).toBe(String(esperados.length));
  });

  test.each([['.*'], ['('], ['[a-z]+'], ['\\']])('trata %s como texto, no como expresión regular', async (q) => {
    const res = await listar(`?q=${encodeURIComponent(q)}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  test('un q vacío o solo con espacios no filtra', async () => {
    const res = await listar('?q=%20%20');

    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('3');
  });

  test('se combina con ?cerca=: filtra y ordena por distancia', async () => {
    const res = await listar(`?q=padel&cerca=${CERCA}`);

    expect(nombres(res)).toEqual(['Club Pádel Nervión', 'Pádel Triana']);
    expect(res.headers['x-total-count']).toBe('2');
  });

  test('devuelve 400 VALIDATION_ERROR en q si pasa de 100 caracteres', async () => {
    const res = await listar(`?q=${'a'.repeat(101)}`);

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(res.body.details).toEqual([{ field: 'q', message: expect.any(String) }]);
  });

  test('devuelve 400 VALIDATION_ERROR si q viene repetido', async () => {
    const res = await listar('?q=a&q=b');

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(res.body.details).toEqual([{ field: 'q', message: expect.any(String) }]);
  });
});

describe('paginación del listado', () => {
  test('pagina con limit y offset; X-Total-Count sigue siendo el total', async () => {
    await crearClub('Club A', NERVION);
    await crearClub('Club B', TRIANA);
    await crearClub('Club C', MADRID);

    const res = await listar('?limit=2&offset=1');

    expect(nombres(res)).toEqual(['Club B', 'Club C']);
    expect(res.headers['x-total-count']).toBe('3');
  });

  test('pide 20 por defecto', async () => {
    await Promise.all(Array.from({ length: 21 }, (_, i) => crearClub(`Club ${i + 1}`, NERVION)));

    const res = await listar();

    expect(res.body).toHaveLength(20);
    expect(res.headers['x-total-count']).toBe('21');
  });

  test('solo pregunta a SPACE por los clubes de la página si no hay ?cerca=', async () => {
    await crearClub('Club A', NERVION);
    await crearClub('Club B', TRIANA);
    await crearClub('Club C', MADRID);

    await listar('?limit=1');

    expect(space.getContract).toHaveBeenCalledTimes(1);
  });

  test.each([['?limit=0'], ['?limit=101'], ['?limit=abc'], ['?offset=-1']])('devuelve 400 VALIDATION_ERROR con %s', async (query) => {
    const res = await listar(query);

    expectError(res, 400, 'VALIDATION_ERROR');
  });
});

describe('caché del listado', () => {
  test('la segunda petición igual sale de la caché, sin volver a preguntar a SPACE', async () => {
    await crearClub('Club Pádel Nervión', NERVION);
    const primera = await listar(`?cerca=${CERCA}`);
    const llamadas = space.getContract.mock.calls.length;

    const segunda = await listar(`?cerca=${CERCA}`);

    expect(segunda.body).toEqual(primera.body);
    expect(segunda.headers['x-total-count']).toBe('1');
    expect(space.getContract).toHaveBeenCalledTimes(llamadas);
  });

  test('otra página de la misma búsqueda reutiliza el plan de cada club', async () => {
    await crearClub('Club A', NERVION);
    await crearClub('Club B', TRIANA);
    const primera = await listar(`?cerca=${CERCA}&limit=1`);
    const llamadas = space.evaluateFeature.mock.calls.length;

    const segunda = await listar(`?cerca=${CERCA}&limit=1&offset=1`);

    expect(nombres(primera)).toEqual(['Club A']);
    expect(nombres(segunda)).toEqual(['Club B']);
    expect(llamadas).toBe(2);
    expect(space.evaluateFeature).toHaveBeenCalledTimes(llamadas);
  });

  test('no guarda un listado con SPACE caído: la siguiente petición ya trae el plan', async () => {
    const club = await crearClub('Club Pádel Nervión', NERVION);
    premium(club);
    space.getContract.mockRejectedValueOnce(spaceDown());
    space.evaluateFeature.mockRejectedValueOnce(spaceDown());
    await listar(`?cerca=${CERCA}`);

    const res = await listar(`?cerca=${CERCA}`);

    expect(res.body[0]).toMatchObject({ plan: 'premium', destacado: true });
  });

  test('se invalida al crear un club', async () => {
    await crearClub('Pádel Triana', TRIANA);
    await listar();

    const alta = await request(app).post('/api/v1/clubes').set('Authorization', bearer(tokenAdmin())).send(datosClub());
    const res = await listar();

    expect(alta.status).toBe(201);
    expect(nombres(res)).toEqual(['Club Pádel Nervión', 'Pádel Triana']);
  });

  test('se invalida al editar un club', async () => {
    const club = await crearClub('Club Pádel Nervión', NERVION, { adminId: ADMIN_ID });
    await listar();

    await request(app)
      .put(`/api/v1/clubes/${club.id}`)
      .set('Authorization', bearer(tokenAdmin()))
      .send(datosClub({ nombre: 'Nervión Pádel Club' }));
    const res = await listar();

    expect(nombres(res)).toEqual(['Nervión Pádel Club']);
  });

  test('se invalida al borrar un club', async () => {
    const club = await crearClub('Club Pádel Nervión', NERVION, { adminId: ADMIN_ID });
    await listar();

    await request(app).delete(`/api/v1/clubes/${club.id}`).set('Authorization', bearer(tokenAdmin()));
    const res = await listar();

    expect(res.body).toEqual([]);
  });

  test('invalidateClubesCache() la vacía (la tienen que llamar pistas, fotos y suscripción)', async () => {
    const club = await crearClub('Club Pádel Nervión', NERVION);
    await listar();
    await Pista.create({ clubId: club._id, nombre: 'Pista 1', tipo: 'cristal', exterior: true, precioHora: 16 });
    const cacheada = await listar();

    invalidateClubesCache();
    const res = await listar();

    expect(cacheada.body[0].resumenPistas.total).toBe(0);
    expect(res.body[0].resumenPistas.total).toBe(1);
  });
});

describe('ubicación GeoJSON del club', () => {
  test('al cambiar la dirección, ?cerca= usa las coordenadas nuevas', async () => {
    const club = await crearClub('Club Pádel Nervión', NERVION, { adminId: ADMIN_ID });
    await crearClub('Pádel Triana', TRIANA);
    geocoding.geocode.mockResolvedValue({ ...MADRID });

    await request(app)
      .put(`/api/v1/clubes/${club.id}`)
      .set('Authorization', bearer(tokenAdmin()))
      .send(datosClub({ nombre: 'Club Pádel Nervión', direccion: 'Calle de Alcalá 100, Madrid' }));
    const res = await listar(`?cerca=${CERCA}`);

    expect(nombres(res)).toEqual(['Pádel Triana', 'Club Pádel Nervión']);
    expect(res.body[1].distanciaKm).toBeGreaterThan(350);
  });

  test('syncUbicacion completa los clubes guardados antes de tener ubicación', async () => {
    const { insertedId } = await Club.collection.insertOne({
      ...datosClub({ nombre: 'Club antiguo' }),
      adminId: nuevoAdmin(),
      geo: NERVION,
      fotos: [],
    });

    await Club.syncUbicacion();
    const res = await listar(`?cerca=${CERCA}`);

    expect(res.body.map((club) => club.id)).toEqual([String(insertedId)]);
  });
});
