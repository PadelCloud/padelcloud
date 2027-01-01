// Sin broker: los eventos se quedan en el outbox, que es lo que se comprueba.
jest.mock('../../src/events/broker', () => ({ getChannel: jest.fn(() => null) }));

const request = require('supertest');
const app = require('../../src/app');
const Club = require('../../src/models/Club');
const Pista = require('../../src/models/Pista');
const OutboxEvent = require('../../src/models/OutboxEvent');
const relay = require('../../src/events/relay');
const geocoding = require('../../src/clients/geocoding');
const AppError = require('../../src/errors/AppError');
const space = require('../../src/clients/space');
const s3 = require('../../src/clients/s3');
const clubesService = require('../../src/services/clubes');
const { tokenAdmin, tokenJugador, bearer, ADMIN_ID } = require('../helpers/auth');
const { datosClub, crearClub, SEVILLA } = require('../helpers/clubes');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { expectError, spaceDown, geocodingDown, direccionNoEncontrada } = require('../helpers/errors');

// En los tests in-process se mockea nuestro cliente de SPACE (infra/pricing/README.md §8).
jest.mock('../../src/clients/space');
jest.mock('../../src/clients/s3');

const REQUEST_ID = 'req-clubes';
const OTRO_ADMIN_ID = '6751a0c2e4b0a1b2c3d4e6ff';
const NO_EXISTE = '6751a0c2e4b0a1b2c3d4e5aa';
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

const conToken = (req, token) => (token ? req.set('Authorization', bearer(token)) : req);
const send = (method, path, token) => conToken(request(app)[method](`/api/v1${path}`).set('X-Request-Id', REQUEST_ID), token);

const postClub = (body, token = tokenAdmin()) => send('post', '/clubes', token).send(body);
const getClub = (id) => send('get', `/clubes/${id}`);
const putClub = (id, body, token = tokenAdmin()) => send('put', `/clubes/${id}`, token).send(body);
const deleteClub = (id, token = tokenAdmin()) => send('delete', `/clubes/${id}`, token);

// El 404 del club y no el genérico de una ruta que no existe.
function expectClubNotFound(res) {
  expectError(res, 404, 'NOT_FOUND');
  expect(res.body.message).toBe('El club no existe');
}

function expectValidationError(res, field) {
  expectError(res, 400, 'VALIDATION_ERROR');
  expect(res.body.details).toEqual(expect.arrayContaining([{ field, message: expect.any(String) }]));
}

const SIN_PISTAS = { total: 0, exteriores: 0, precioDesde: null };
const spaceIntegrationError = () => new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');

// Club en plan Pro, que no incluye destacadoCercania.
function mockPlan(plan = 'pro', destacado = false) {
  space.getContract.mockResolvedValue({ plan, addOns: { packPistas: 0, packReservas: 0 } });
  space.evaluateFeature.mockResolvedValue({ allowed: destacado });
}

beforeAll(connectDb, DB_TIMEOUT);
afterAll(disconnectDb);
// El cliente de geocoding llamaría a Nominatim: se simula con el centro de Sevilla (su test es tests/unit/geocoding.test.js).
beforeEach(() => {
  mockPlan();
  jest.spyOn(geocoding, 'geocode').mockResolvedValue({ ...SEVILLA });
});
afterEach(async () => {
  jest.resetAllMocks();
  jest.restoreAllMocks();
  await relay.stop();
  await Promise.all([Club.deleteMany({}), Pista.deleteMany({}), OutboxEvent.deleteMany({})]);
});

const crearPista = (clubId, datos) => Pista.create({ clubId, tipo: 'cristal', ...datos });
const eventos = async (type) => (await OutboxEvent.find({ type }).sort({ _id: 1 }).lean()).map((e) => e.data);

describe('POST /api/v1/clubes', () => {
  test('crea el club del admin y responde 201 con Location y el club', async () => {
    const res = await postClub(datosClub());

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/v1/clubes/${res.body.id}`);
    expect(res.body).toMatchObject({
      id: expect.stringMatching(/^[0-9a-f]{24}$/),
      ...datosClub(),
      geo: { lat: expect.any(Number), lng: expect.any(Number) },
      fotos: [],
      adminId: ADMIN_ID,
      creadoEn: expect.stringMatching(ISO_UTC),
      actualizadoEn: expect.stringMatching(ISO_UTC),
    });
    expect(res.body).not.toHaveProperty('_id');
    expect(res.body).not.toHaveProperty('__v');
    expect(await Club.countDocuments({ adminId: ADMIN_ID })).toBe(1);
  });

  test('quita los espacios de los extremos del nombre y la dirección', async () => {
    const res = await postClub(datosClub({ nombre: '  Pádel Triana ', direccion: ' Calle Betis 41, Sevilla  ' }));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ nombre: 'Pádel Triana', direccion: 'Calle Betis 41, Sevilla' });
  });

  test('ignora los campos que calcula el servidor aunque vengan en el cuerpo', async () => {
    const cuerpo = {
      ...datosClub(),
      id: NO_EXISTE,
      adminId: OTRO_ADMIN_ID,
      geo: { lat: 0, lng: 0 },
      fotos: [{ url: 'https://example.com/foto.jpg' }],
      creadoEn: '2020-01-01T00:00:00Z',
    };

    const res = await postClub(cuerpo);

    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe(NO_EXISTE);
    expect(res.body.adminId).toBe(ADMIN_ID);
    expect(res.body.geo).not.toEqual({ lat: 0, lng: 0 });
    expect(res.body.fotos).toEqual([]);
    expect(res.body.creadoEn).not.toBe('2020-01-01T00:00:00.000Z');
  });

  test.each([
    ['el nombre está vacío', { nombre: '' }, 'nombre'],
    ['el nombre solo tiene espacios', { nombre: '   ' }, 'nombre'],
    ['el nombre tiene menos de 3 caracteres', { nombre: 'AB' }, 'nombre'],
    ['el nombre no es un texto', { nombre: 123 }, 'nombre'],
    ['falta la dirección', { direccion: undefined }, 'direccion'],
    ['la dirección no es un texto', { direccion: { calle: 'Betis' } }, 'direccion'],
    ['falta el horario', { horario: undefined }, 'horario'],
    ['el horario está vacío', { horario: [] }, 'horario'],
    ['el horario no es una lista', { horario: 'de 8 a 23' }, 'horario'],
    ['una hora no es válida', { horario: [{ dias: [1], apertura: '25:00', cierre: '23:00' }] }, 'horario.0.apertura'],
    ['una hora no tiene el formato HH:MM', { horario: [{ dias: [1], apertura: '8:00', cierre: '23:00' }] }, 'horario.0.apertura'],
    ['el cierre es anterior a la apertura', { horario: [{ dias: [1], apertura: '22:00', cierre: '09:00' }] }, 'horario.0.cierre'],
    ['el cierre es igual a la apertura', { horario: [{ dias: [1], apertura: '10:00', cierre: '10:00' }] }, 'horario.0.cierre'],
    ['un día es mayor que 7', { horario: [{ dias: [1, 8], apertura: '08:00', cierre: '23:00' }] }, 'horario.0.dias'],
    ['un día es 0', { horario: [{ dias: [0], apertura: '08:00', cierre: '23:00' }] }, 'horario.0.dias'],
    ['un día no es entero', { horario: [{ dias: [1.5], apertura: '08:00', cierre: '23:00' }] }, 'horario.0.dias'],
    ['un día se repite', { horario: [{ dias: [1, 1], apertura: '08:00', cierre: '23:00' }] }, 'horario.0.dias'],
    ['una franja no tiene días', { horario: [{ dias: [], apertura: '08:00', cierre: '23:00' }] }, 'horario.0.dias'],
    ['los días de una franja son null', { horario: [{ dias: null, apertura: '08:00', cierre: '23:00' }] }, 'horario.0.dias'],
    ['una franja es null', { horario: [null] }, 'horario'],
    ['el horario es una franja suelta y no una lista', { horario: { dias: [1], apertura: '08:00', cierre: '23:00' } }, 'horario'],
  ])('devuelve 400 VALIDATION_ERROR si %s', async (_caso, cambio, field) => {
    const res = await postClub(datosClub(cambio));

    expectValidationError(res, field);
    expect(await Club.countDocuments()).toBe(0);
  });

  test('devuelve 400 VALIDATION_ERROR con todos los campos que fallan a la vez', async () => {
    const res = await postClub({ nombre: '', horario: [] });

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(res.body.details.map((d) => d.field).sort()).toEqual(['direccion', 'horario', 'nombre']);
  });

  test.each([
    ['es una lista', [datosClub()]],
    ['está vacío', undefined],
  ])('devuelve 400 VALIDATION_ERROR si el cuerpo %s', async (_caso, body) => {
    const res = await postClub(body);

    expectValidationError(res, 'body');
  });

  test.each([
    ['un texto con otro tipo', { nombre: 123 }, 'nombre'],
    ['días que no son una lista', { horario: [{ dias: null, apertura: '08:00', cierre: '23:00' }] }, 'horario.0.dias'],
  ])('no devuelve mensajes internos de Mongoose ni de JavaScript con %s', async (_caso, cambio, field) => {
    const res = await postClub(datosClub(cambio));

    expectValidationError(res, field);
    expect(JSON.stringify(res.body)).not.toMatch(/Cast to|failed for value|Path `|Cannot read|undefined|null \(/);
  });

  test('devuelve 401 UNAUTHORIZED sin token', async () => {
    const res = await postClub(datosClub(), null);

    expectError(res, 401, 'UNAUTHORIZED');
  });

  test('devuelve 403 FORBIDDEN si quien lo da de alta es un jugador', async () => {
    const res = await postClub(datosClub(), tokenJugador());

    expectError(res, 403, 'FORBIDDEN');
    expect(await Club.countDocuments()).toBe(0);
  });

  test('devuelve 409 CONFLICT si el admin ya tiene un club', async () => {
    await crearClub();

    const res = await postClub(datosClub({ nombre: 'Segundo club' }));

    expectError(res, 409, 'CONFLICT');
    expect(await Club.countDocuments({ adminId: ADMIN_ID })).toBe(1);
  });

  test('si llegan dos altas a la vez del mismo admin, solo se crea un club', async () => {
    await Club.init();

    const [a, b] = await Promise.all([postClub(datosClub()), postClub(datosClub({ nombre: 'Otro club' }))]);

    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await Club.countDocuments({ adminId: ADMIN_ID })).toBe(1);
  });
});

describe('GET /api/v1/clubes/{id}', () => {
  test('devuelve 200 con el club sin pedir token', async () => {
    const club = await crearClub();

    const res = await getClub(club.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: club.id, ...datosClub(), adminId: ADMIN_ID, fotos: [] });
  });

  test('devuelve 400 INVALID_ID si el id está mal formado', async () => {
    const res = await getClub('abc');

    expectError(res, 400, 'INVALID_ID');
    expect(res.body.details).toEqual([{ field: 'id', message: expect.any(String) }]);
  });

  test('devuelve 404 NOT_FOUND si el club no existe', async () => {
    const res = await getClub(NO_EXISTE);

    expectClubNotFound(res);
  });
});

describe('PUT /api/v1/clubes/{id}', () => {
  const nuevosDatos = () =>
    datosClub({
      nombre: 'Nervión Indoor Pádel',
      direccion: 'Calle Luis de Morales 3, Sevilla',
      horario: [{ dias: [6, 7], apertura: '09:00', cierre: '21:00' }],
    });

  test('reemplaza los campos editables y responde 200 con el club', async () => {
    const club = await crearClub({
      horario: [
        { dias: [1, 2, 3], apertura: '08:00', cierre: '23:00' },
        { dias: [4, 5], apertura: '10:00', cierre: '22:00' },
      ],
    });

    const res = await putClub(club.id, nuevosDatos());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: club.id, ...nuevosDatos(), adminId: ADMIN_ID });
    const guardado = await getClub(club.id);
    expect(guardado.body.horario).toEqual(nuevosDatos().horario);
  });

  test('ignora los campos que calcula el servidor aunque vengan en el cuerpo', async () => {
    const club = await crearClub({ fotos: [{ url: 'https://example.com/a.jpg', key: 'clubes/x/a.jpg' }] });
    const original = (await getClub(club.id)).body;

    const res = await putClub(club.id, {
      ...nuevosDatos(),
      id: NO_EXISTE,
      adminId: OTRO_ADMIN_ID,
      fotos: [],
      creadoEn: '2020-01-01T00:00:00Z',
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: club.id, adminId: ADMIN_ID, fotos: original.fotos, creadoEn: original.creadoEn });
  });

  test('conserva las coordenadas si la dirección no cambia', async () => {
    const club = await crearClub({ geo: { lat: 37.1, lng: -5.9 } });

    const res = await putClub(club.id, datosClub({ nombre: 'Nuevo nombre' }));

    expect(res.status).toBe(200);
    expect(res.body.geo).toEqual({ lat: 37.1, lng: -5.9 });
  });

  test('devuelve 400 VALIDATION_ERROR si falta un campo editable, porque PUT reemplaza el club entero', async () => {
    const club = await crearClub();

    const res = await putClub(club.id, { nombre: 'Solo el nombre' });

    expectValidationError(res, 'direccion');
    expectValidationError(res, 'horario');
    expect((await Club.findById(club.id)).nombre).toBe(datosClub().nombre);
  });

  test('devuelve 400 VALIDATION_ERROR si el horario no es válido y no guarda nada', async () => {
    const club = await crearClub();

    const res = await putClub(club.id, datosClub({ horario: [{ dias: [9], apertura: '08:00', cierre: '23:00' }] }));

    expectValidationError(res, 'horario.0.dias');
    expect((await Club.findById(club.id)).horario[0].dias).toEqual(datosClub().horario[0].dias);
  });

  test('devuelve 409 CONFLICT si el club ha cambiado mientras se editaba, sin guardar la segunda edición', async () => {
    const club = await crearClub();
    const [copiaA, copiaB] = await Promise.all([clubesService.findById(club.id), clubesService.findById(club.id)]);
    await clubesService.replace(copiaA, nuevosDatos());

    const err = await clubesService.replace(copiaB, datosClub({ nombre: 'Edición perdida' })).catch((e) => e);

    expect(err).toMatchObject({ status: 409, code: 'CONFLICT' });
    expect((await Club.findById(club.id)).nombre).toBe(nuevosDatos().nombre);
  });

  test('devuelve 404 NOT_FOUND si el club se borra mientras se editaba', async () => {
    const club = await crearClub();
    const copia = await clubesService.findById(club.id);
    await Club.deleteOne({ _id: club.id });

    const err = await clubesService.replace(copia, nuevosDatos()).catch((e) => e);

    expect(err).toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'El club no existe' });
    expect(await Club.exists({ _id: club.id })).toBeNull();
  });

  test('devuelve 401 UNAUTHORIZED sin token', async () => {
    const club = await crearClub();

    const res = await putClub(club.id, nuevosDatos(), null);

    expectError(res, 401, 'UNAUTHORIZED');
  });

  test('devuelve 403 FORBIDDEN si el club es de otro admin', async () => {
    const club = await crearClub({ adminId: OTRO_ADMIN_ID });

    const res = await putClub(club.id, nuevosDatos());

    expectError(res, 403, 'FORBIDDEN');
    expect((await Club.findById(club.id)).nombre).toBe(datosClub().nombre);
  });

  test('devuelve 404 NOT_FOUND si el club no existe', async () => {
    const res = await putClub(NO_EXISTE, nuevosDatos());

    expectClubNotFound(res);
  });

  test('devuelve 400 INVALID_ID si el id está mal formado', async () => {
    const res = await putClub('abc', nuevosDatos());

    expectError(res, 400, 'INVALID_ID');
  });
});

describe('DELETE /api/v1/clubes/{id}', () => {
  test('borra el club, responde 204 sin cuerpo y un GET posterior da 404', async () => {
    const club = await crearClub();

    const res = await deleteClub(club.id);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expectClubNotFound(await getClub(club.id));
  });

  test('después de borrarlo, el admin puede dar de alta otro club', async () => {
    const club = await crearClub();
    await deleteClub(club.id);

    const res = await postClub(datosClub());

    expect(res.status).toBe(201);
  });

  test('devuelve 401 UNAUTHORIZED sin token', async () => {
    const club = await crearClub();

    const res = await deleteClub(club.id, null);

    expectError(res, 401, 'UNAUTHORIZED');
    expect(await Club.exists({ _id: club.id })).toBeTruthy();
  });

  test('devuelve 403 FORBIDDEN si el club es de otro admin', async () => {
    const club = await crearClub({ adminId: OTRO_ADMIN_ID });

    const res = await deleteClub(club.id);

    expectError(res, 403, 'FORBIDDEN');
    expect(await Club.exists({ _id: club.id })).toBeTruthy();
  });

  test('devuelve 404 NOT_FOUND si el club no existe', async () => {
    const res = await deleteClub(NO_EXISTE);

    expectClubNotFound(res);
  });

  // Con la A7, el segundo borrado publicaría otro club.eliminado y repetiría la cascada.
  test('devuelve 404 NOT_FOUND si otra petición borra el club después de leerlo', async () => {
    const club = await crearClub();
    const { findById } = Club;
    jest.spyOn(Club, 'findById').mockImplementationOnce(async (...args) => {
      const leido = await findById.apply(Club, args);
      await Club.deleteOne({ _id: leido._id });
      return leido;
    });

    const res = await deleteClub(club.id);

    expectClubNotFound(res);
  });

  test('con dos DELETE a la vez (doble clic) uno da 204 y el otro 404', async () => {
    const club = await crearClub();

    const results = await Promise.all([deleteClub(club.id), deleteClub(club.id)]);

    expect(results.map((res) => res.status).sort()).toEqual([204, 404]);
  });
});

describe('plan, destacado y resumen de pistas en las respuestas', () => {
  test('el GET incluye el plan del club, si es destacado y el resumen de pistas', async () => {
    const club = await crearClub();

    const res = await getClub(club.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ plan: 'pro', destacado: false, resumenPistas: SIN_PISTAS });
  });

  test('un club Premium sale destacado', async () => {
    mockPlan('premium', true);
    const club = await crearClub();

    const res = await getClub(club.id);

    expect(res.body).toMatchObject({ plan: 'premium', destacado: true });
  });

  test('pregunta a SPACE por el club de la ruta y reenvía el X-Request-Id', async () => {
    const club = await crearClub();

    await getClub(club.id);

    expect(space.getContract).toHaveBeenCalledWith(club.id, { requestId: REQUEST_ID });
    expect(space.evaluateFeature).toHaveBeenCalledWith(club.id, 'destacadoCercania', { requestId: REQUEST_ID });
  });

  test.each([
    ['no responde (503)', spaceDown],
    ['da un error de integración, como un club sin contrato (500)', spaceIntegrationError],
  ])('si SPACE %s, el GET responde 200 con plan null y sin destacar', async (_caso, error) => {
    space.getContract.mockRejectedValue(error());
    space.evaluateFeature.mockRejectedValue(error());
    const club = await crearClub();

    const res = await getClub(club.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: club.id, plan: null, destacado: false, resumenPistas: SIN_PISTAS });
  });

  test('si solo falla la consulta de destacado, mantiene el plan y no lo destaca', async () => {
    space.evaluateFeature.mockRejectedValue(spaceDown());
    const club = await crearClub();

    const res = await getClub(club.id);

    expect(res.body).toMatchObject({ plan: 'pro', destacado: false });
  });

  test('un error que no viene de SPACE no se oculta: responde 500', async () => {
    space.getContract.mockRejectedValue(new TypeError('fallo de programación'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const club = await crearClub();

    const res = await getClub(club.id);

    expectError(res, 500, 'INTERNAL_ERROR');
  });

  test('el alta y la edición también devuelven plan, destacado y resumen de pistas', async () => {
    const alta = await postClub(datosClub());
    const edicion = await putClub(alta.body.id, datosClub({ nombre: 'Nombre nuevo' }));

    for (const res of [alta, edicion]) {
      expect(res.body).toMatchObject({ plan: 'pro', destacado: false, resumenPistas: SIN_PISTAS });
    }
  });
});

describe('resumen de pistas y pistas del club al cambiar la dirección', () => {
  test('el GET resume las pistas del club: total, exteriores y precio más barato', async () => {
    const club = await crearClub();
    const otro = await crearClub({ adminId: OTRO_ADMIN_ID });
    await crearPista(club.id, { nombre: 'Pista 1', exterior: true, precioHora: 16 });
    await crearPista(club.id, { nombre: 'Pista 2', exterior: false, precioHora: 12.5 });
    await crearPista(otro.id, { nombre: 'Ajena', exterior: true, precioHora: 5 });

    const res = await getClub(club.id);

    expect(res.body.resumenPistas).toEqual({ total: 2, exteriores: 1, precioDesde: 12.5 });
  });

  test('si cambian las coordenadas del club, publica pista.actualizada de cada pista suya con el geo nuevo, y no de las de otros clubes', async () => {
    const club = await crearClub({ geo: { lat: 37.1, lng: -5.9 } });
    const otro = await crearClub({ adminId: OTRO_ADMIN_ID });
    const pista = await crearPista(club.id, { nombre: 'Pista 1', exterior: true, precioHora: 16 });
    await crearPista(otro.id, { nombre: 'Ajena', exterior: true, precioHora: 10 });
    jest.spyOn(geocoding, 'geocode').mockResolvedValue({ lat: 37.4, lng: -6 });

    const res = await putClub(club.id, datosClub({ direccion: 'Calle Betis 41, Sevilla' }));

    expect(res.body.geo).toEqual({ lat: 37.4, lng: -6 });
    expect(await eventos('pista.actualizada')).toEqual([
      { pistaId: pista.id, clubId: club.id, nombre: 'Pista 1', tipo: 'cristal', exterior: true, precioHora: 16, geo: { lat: 37.4, lng: -6 }, horario: datosClub().horario },
    ]);
  });

  test('no publica nada si la dirección cambia pero las coordenadas son las mismas', async () => {
    const club = await crearClub({ geo: { lat: 37.1, lng: -5.9 } });
    await crearPista(club.id, { nombre: 'Pista 1', exterior: true, precioHora: 16 });
    jest.spyOn(geocoding, 'geocode').mockResolvedValue({ lat: 37.1, lng: -5.9 });

    await putClub(club.id, datosClub({ direccion: 'Avenida de Eduardo Dato 22, 41005 Sevilla' }));

    expect(await eventos('pista.actualizada')).toEqual([]);
  });

  test('no vuelve a geocodificar ni publica nada si la dirección no cambia', async () => {
    const club = await crearClub();
    await crearPista(club.id, { nombre: 'Pista 1', exterior: true, precioHora: 16 });
    const geocode = jest.spyOn(geocoding, 'geocode');

    await putClub(club.id, datosClub({ nombre: 'Nombre nuevo' }));

    expect(geocode).not.toHaveBeenCalled();
    expect(await eventos('pista.actualizada')).toEqual([]);
  });
});

describe('coordenadas de la dirección con el geocoding (A5)', () => {
  const TRIANA = { lat: 37.3829, lng: -6.0031 };

  test('el alta guarda las coordenadas de la dirección y reenvía el X-Request-Id al geocoding', async () => {
    geocoding.geocode.mockResolvedValue(TRIANA);

    const res = await postClub(datosClub({ direccion: 'Calle Betis 41, Sevilla' }));

    expect(res.status).toBe(201);
    expect(res.body.geo).toEqual(TRIANA);
    expect(geocoding.geocode).toHaveBeenCalledWith('Calle Betis 41, Sevilla', { requestId: REQUEST_ID });
  });

  test('no gasta una búsqueda de dirección si el resto del club no es válido', async () => {
    const res = await postClub(datosClub({ nombre: 'X' }));

    expectValidationError(res, 'nombre');
    expect(geocoding.geocode).not.toHaveBeenCalled();
  });

  test('si la dirección no existe, el alta da 400 VALIDATION_ERROR en direccion y no crea nada', async () => {
    geocoding.geocode.mockRejectedValue(direccionNoEncontrada());

    const res = await postClub(datosClub({ direccion: 'Calle que no existe 999, Nada' }));

    expectValidationError(res, 'direccion');
    expect(await Club.countDocuments()).toBe(0);
    expect(space.createContract).not.toHaveBeenCalled();
    expect(await eventos('club.creado')).toEqual([]);
  });

  test('si el geocoding no responde, el alta da 503 con la dependencia y no crea nada', async () => {
    geocoding.geocode.mockRejectedValue(geocodingDown());

    const res = await postClub(datosClub());

    expectError(res, 503, 'SERVICE_UNAVAILABLE', [{ field: 'dependency', message: 'geocoding' }]);
    expect(await Club.countDocuments()).toBe(0);
    expect(space.createContract).not.toHaveBeenCalled();
  });

  test('al cambiar la dirección guarda las coordenadas nuevas', async () => {
    const club = await crearClub();
    geocoding.geocode.mockResolvedValue(TRIANA);

    const res = await putClub(club.id, datosClub({ direccion: 'Calle Betis 41, Sevilla' }));

    expect(res.status).toBe(200);
    expect(res.body.geo).toEqual(TRIANA);
    expect(geocoding.geocode).toHaveBeenCalledWith('Calle Betis 41, Sevilla', { requestId: REQUEST_ID });
  });

  test.each([
    ['no existe', direccionNoEncontrada, 400],
    ['no se puede buscar porque el geocoding no responde', geocodingDown, 503],
  ])('si la dirección nueva %s, el PUT falla y el club se queda como estaba', async (_caso, error, status) => {
    const club = await crearClub();
    await crearPista(club.id, { nombre: 'Pista 1', exterior: true, precioHora: 16 });
    geocoding.geocode.mockRejectedValue(error());

    const res = await putClub(club.id, datosClub({ nombre: 'Nombre nuevo', direccion: 'Calle Betis 41, Sevilla' }));

    expect(res.status).toBe(status);
    const guardado = await Club.findById(club.id).lean();
    expect(guardado).toMatchObject({ nombre: datosClub().nombre, direccion: datosClub().direccion, geo: SEVILLA });
    expect(await eventos('pista.actualizada')).toEqual([]);
  });
});

describe('alta del club: contrato en SPACE y club.creado (A7)', () => {
  test('crea en SPACE el contrato Básico del club, con su nombre, y reenvía el X-Request-Id', async () => {
    const res = await postClub(datosClub());

    expect(res.status).toBe(201);
    expect(space.createContract).toHaveBeenCalledTimes(1);
    expect(space.createContract).toHaveBeenCalledWith(
      res.body.id,
      { plan: 'basico', nombre: 'Club Pádel Nervión' },
      { requestId: REQUEST_ID },
    );
  });

  test('publica club.creado con el clubId, el adminId y el nombre', async () => {
    const res = await postClub(datosClub());

    expect(await eventos('club.creado')).toEqual([{ clubId: res.body.id, adminId: ADMIN_ID, nombre: 'Club Pádel Nervión' }]);
  });

  test('si SPACE no responde, devuelve 503 SERVICE_UNAVAILABLE, no deja el club guardado ni publica club.creado', async () => {
    space.createContract.mockRejectedValue(spaceDown());

    const res = await postClub(datosClub());

    expectError(res, 503, 'SERVICE_UNAVAILABLE', [{ field: 'dependency', message: 'space' }]);
    expect(await Club.countDocuments()).toBe(0);
    expect(await eventos('club.creado')).toEqual([]);
  });

  test('si SPACE da un error de integración, devuelve 500 y tampoco deja el club guardado', async () => {
    space.createContract.mockRejectedValue(spaceIntegrationError());

    const res = await postClub(datosClub());

    expectError(res, 500, 'INTERNAL_ERROR');
    expect(await Club.countDocuments()).toBe(0);
    expect(await eventos('club.creado')).toEqual([]);
  });

  test('si además falla el borrado del club, responde con el error de SPACE y lo deja en el log', async () => {
    space.createContract.mockRejectedValue(spaceDown());
    jest.spyOn(Club, 'deleteOne').mockRejectedValueOnce(new Error('Mongo no responde'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await postClub(datosClub());

    expectError(res, 503, 'SERVICE_UNAVAILABLE', [{ field: 'dependency', message: 'space' }]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(REQUEST_ID));
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Mongo no responde'));
  });

  test('después de un alta fallida por SPACE, el admin puede volver a intentarlo', async () => {
    space.createContract.mockRejectedValueOnce(spaceDown());
    await postClub(datosClub());

    const res = await postClub(datosClub());

    expect(res.status).toBe(201);
    expect(await Club.countDocuments({ adminId: ADMIN_ID })).toBe(1);
  });

  test.each([
    ['el cuerpo no es válido', () => postClub(datosClub({ nombre: '' }))],
    ['el admin ya tiene un club', async () => crearClub().then(() => postClub(datosClub({ nombre: 'Segundo club' })))],
  ])('no crea contrato ni publica club.creado si %s', async (_caso, alta) => {
    await alta();

    expect(space.createContract).not.toHaveBeenCalled();
    expect(await eventos('club.creado')).toEqual([]);
  });

  test('sin RabbitMQ el alta responde 201 y club.creado queda pendiente en el outbox', async () => {
    const res = await postClub(datosClub());

    expect(res.status).toBe(201);
    const pendientes = await OutboxEvent.find({ type: 'club.creado', publishedAt: null }).lean();
    expect(pendientes.map((e) => e.data.clubId)).toEqual([res.body.id]);
  });
});

describe('baja del club: cascada de pistas, contrato y club.eliminado (A7)', () => {
  const tipos = async () => (await OutboxEvent.find().sort({ _id: 1 }).lean()).map((e) => e.type);

  async function clubConPistas() {
    const club = await crearClub();
    const pistas = [
      await crearPista(club.id, { nombre: 'Pista 1', exterior: true, precioHora: 16 }),
      await crearPista(club.id, { nombre: 'Pista 2', exterior: false, precioHora: 12 }),
    ];
    return { club, pistas };
  }

  test('borra las pistas del club y publica un pista.eliminada por cada una, sin tocar las de otros clubes', async () => {
    const { club, pistas } = await clubConPistas();
    const otro = await crearClub({ adminId: OTRO_ADMIN_ID });
    await crearPista(otro.id, { nombre: 'Ajena', exterior: true, precioHora: 10 });

    const res = await deleteClub(club.id);

    expect(res.status).toBe(204);
    expect(await Pista.countDocuments({ clubId: club.id })).toBe(0);
    expect(await Pista.countDocuments({ clubId: otro.id })).toBe(1);
    expect(await eventos('pista.eliminada')).toEqual(pistas.map((p) => ({ pistaId: p.id, clubId: club.id })));
  });

  test('publica club.eliminado con el clubId y el adminId después de todos los pista.eliminada', async () => {
    const { club } = await clubConPistas();

    await deleteClub(club.id);

    expect(await tipos()).toEqual(['pista.eliminada', 'pista.eliminada', 'club.eliminado']);
    expect(await eventos('club.eliminado')).toEqual([{ clubId: club.id, adminId: ADMIN_ID }]);
  });

  test('elimina el contrato del club en SPACE y reenvía el X-Request-Id', async () => {
    const club = await crearClub();

    await deleteClub(club.id);

    expect(space.deleteContract).toHaveBeenCalledTimes(1);
    expect(space.deleteContract).toHaveBeenCalledWith(club.id, { requestId: REQUEST_ID });
  });

  test('borra de R2 todas las fotos del club y reenvía el X-Request-Id', async () => {
    const club = await crearClub();

    await deleteClub(club.id);

    expect(s3.deleteAllFromClub).toHaveBeenCalledWith(club.id, { requestId: REQUEST_ID });
  });

  // Las fotos van primero (revisión de la #145): con R2 caído, el club no se queda sin contrato en SPACE.
  test('si R2 no responde, no toca el contrato ni las pistas, y la baja se puede repetir', async () => {
    s3.deleteAllFromClub.mockRejectedValueOnce(
      new AppError(503, 'SERVICE_UNAVAILABLE', 'R2 no responde', [{ field: 'dependency', message: 'r2' }]),
    );
    const { club } = await clubConPistas();

    expectError(await deleteClub(club.id), 503, 'SERVICE_UNAVAILABLE');
    expect(space.deleteContract).not.toHaveBeenCalled();
    expect(await Club.exists({ _id: club.id })).toBeTruthy();
    expect(await Pista.countDocuments({ clubId: club.id })).toBe(2);
    expect(await tipos()).toEqual([]);

    expect((await deleteClub(club.id)).status).toBe(204);
    expect(await tipos()).toEqual(['pista.eliminada', 'pista.eliminada', 'club.eliminado']);
  });

  test.each([
    ['no responde', spaceDown, 503, 'SERVICE_UNAVAILABLE'],
    ['da un error de integración', spaceIntegrationError, 500, 'INTERNAL_ERROR'],
  ])('si SPACE %s al eliminar el contrato, no borra nada ni publica eventos', async (_caso, error, status, code) => {
    space.deleteContract.mockRejectedValue(error());
    const { club } = await clubConPistas();

    const res = await deleteClub(club.id);

    expectError(res, status, code);
    expect(await Club.exists({ _id: club.id })).toBeTruthy();
    expect(await Pista.countDocuments({ clubId: club.id })).toBe(2);
    expect(await tipos()).toEqual([]);
  });

  test('si SPACE falla, la baja se puede repetir y termina bien', async () => {
    space.deleteContract.mockRejectedValueOnce(spaceDown());
    const { club } = await clubConPistas();
    await deleteClub(club.id);

    const res = await deleteClub(club.id);

    expect(res.status).toBe(204);
    expect(await tipos()).toEqual(['pista.eliminada', 'pista.eliminada', 'club.eliminado']);
  });

  test('si Mongo falla al borrar el club después de borrar las pistas, la baja se puede repetir y termina bien', async () => {
    const { club } = await clubConPistas();
    jest.spyOn(Club, 'deleteOne').mockRejectedValueOnce(new Error('Mongo no responde'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expectError(await deleteClub(club.id), 500, 'INTERNAL_ERROR');

    const res = await deleteClub(club.id);

    expect(res.status).toBe(204);
    expect(await Club.exists({ _id: club.id })).toBeFalsy();
    expect(await tipos()).toEqual(['pista.eliminada', 'pista.eliminada', 'club.eliminado']);
  });

  // pista.eliminada se guarda antes de borrar la pista (docs/clubes/README.md): con dos bajas a la vez puede salir repetido.
  test('con dos DELETE a la vez, publica un solo club.eliminado y al menos un pista.eliminada por pista', async () => {
    const { club, pistas } = await clubConPistas();

    await Promise.all([deleteClub(club.id), deleteClub(club.id)]);

    expect(await eventos('club.eliminado')).toHaveLength(1);
    const eliminadas = new Set((await eventos('pista.eliminada')).map((e) => e.pistaId));
    expect([...eliminadas].sort()).toEqual(pistas.map((p) => p.id).sort());
  });

  test('si otra petición borra el club después de leerlo, responde 404 y no publica club.eliminado', async () => {
    const club = await crearClub();
    const { findById } = Club;
    jest.spyOn(Club, 'findById').mockImplementationOnce(async (...args) => {
      const leido = await findById.apply(Club, args);
      await Club.deleteOne({ _id: leido._id });
      return leido;
    });

    const res = await deleteClub(club.id);

    expectClubNotFound(res);
    expect(await eventos('club.eliminado')).toEqual([]);
  });

  test.each([
    ['sin token', (club) => deleteClub(club.id, null)],
    ['si el club es de otro admin', (club) => deleteClub(club.id, tokenAdmin({ sub: OTRO_ADMIN_ID }))],
  ])('no elimina el contrato ni publica nada %s', async (_caso, borrar) => {
    const { club } = await clubConPistas();

    await borrar(club);

    expect(space.deleteContract).not.toHaveBeenCalled();
    expect(await tipos()).toEqual([]);
  });
});
