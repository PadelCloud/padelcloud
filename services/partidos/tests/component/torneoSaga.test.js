const request = require('supertest');
const app = require('../../src/app');
const Torneo = require('../../src/models/torneo');
const Partido = require('../../src/models/partido');
const AppError = require('../../src/errors/AppError');
const reservas = require('../../src/clients/reservas');
const space = require('../../src/clients/space');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { tokenAdmin, newId } = require('../helpers/tokens');
const { nuevoTorneo } = require('../helpers/torneos');

// Saga «crear torneo» (comunicacion.md §10, docs/partidos «Crear torneo (saga)»). Reservas y SPACE, mockeados.
jest.mock('../../src/clients/reservas');
jest.mock('../../src/clients/space');

const API = '/api/v1/torneos';
const clubId = newId();
const adminId = newId();
const token = tokenAdmin(clubId, adminId);

const crear = (body = nuevoTorneo()) => request(app).post(API).set('Authorization', `Bearer ${token}`).send(body);

const pistaOcupada = () => new AppError(409, 'PISTA_OCUPADA', 'La pista está ocupada a esa hora');
const reservasCaido = () =>
  new AppError(503, 'SERVICE_UNAVAILABLE', 'El servicio de reservas no está disponible', [
    { field: 'dependency', message: 'reservas' },
  ]);

/** Reservas crea cada reserva con un id nuevo, salvo en las llamadas (empezando en 1) que fallan con `fallos[n]`. */
function reservasQueFallan(fallos = {}) {
  let llamada = 0;
  reservas.crear.mockImplementation(async (reserva) => {
    llamada += 1;
    if (fallos[llamada]) throw fallos[llamada]();
    return { id: newId(), ...reserva };
  });
}

/** Ids de las reservas que Reservas ha creado, en orden (las llamadas que fallan no cuentan). */
async function reservasCreadas() {
  const resultados = await Promise.allSettled(reservas.crear.mock.results.map((r) => r.value));
  return resultados.filter((r) => r.status === 'fulfilled').map((r) => r.value.id);
}
const reservasBorradas = () => reservas.borrar.mock.calls.map(([reservaId]) => String(reservaId));

beforeAll(connectDb, DB_TIMEOUT);
afterAll(disconnectDb);

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  space.consumir.mockResolvedValue({ cabe: true, limite: 2, consumptionId: 'consumo-1' });
  space.revertir.mockResolvedValue(undefined);
  reservas.borrar.mockResolvedValue(undefined);
  reservasQueFallan();
});
afterEach(async () => {
  jest.resetAllMocks();
  jest.restoreAllMocks();
  await Promise.all([Torneo.deleteMany({}), Partido.deleteMany({})]);
});

describe('Saga crear torneo · todas las reservas van bien', () => {
  test('201 confirmado: una reserva por partido con el JWT del admin y sus partidos creados', async () => {
    const body = nuevoTorneo();

    const res = await crear(body);

    expect(res.status).toBe(201);
    expect(res.body.estado).toBe('confirmado');
    expect(res.body.motivoRechazo).toBeNull();
    expect(reservas.crear).toHaveBeenCalledTimes(3);
    body.partidos.forEach(({ pistaId, inicio, fin }, i) => {
      expect(reservas.crear.mock.calls[i][0]).toEqual({ clubId, pistaId, inicio, fin });
      expect(reservas.crear.mock.calls[i][1]).toMatchObject({ authorization: `Bearer ${token}` });
    });
    const ids = await reservasCreadas();
    expect(res.body.partidos.map((p) => p.reservaId)).toEqual(ids);
  });

  test('crea un Partido por reserva, del torneo, organizado por el admin y sin jugadores', async () => {
    const res = await crear();

    const partidos = await Partido.find({ torneoId: res.body.id }).lean();
    expect(partidos.map((p) => String(p.reservaId)).sort()).toEqual((await reservasCreadas()).sort());
    partidos.forEach((p) => {
      expect(p).toMatchObject({ estado: 'abierto', jugadores: [] });
      expect(String(p.clubId)).toBe(clubId);
      expect(String(p.organizadorId)).toBe(adminId);
    });
  });

  test('consume 1 de torneosMes en SPACE para el club del admin y no lo devuelve', async () => {
    await crear();

    expect(space.consumir).toHaveBeenCalledWith(clubId, 'torneos', 'torneosMes', expect.any(Object));
    expect(space.revertir).not.toHaveBeenCalled();
  });
});

describe('Saga crear torneo · falla una reserva (compensación)', () => {
  test('201 rechazado: borra las reservas ya creadas, no crea partidos y explica el motivo', async () => {
    reservasQueFallan({ 3: pistaOcupada });

    const res = await crear();

    expect(res.status).toBe(201);
    expect(res.body.estado).toBe('rechazado');
    expect(res.body.motivoRechazo).toBe('No se ha podido reservar el partido 3: La pista está ocupada a esa hora (PISTA_OCUPADA)');
    expect(reservasBorradas()).toEqual(await reservasCreadas());
    expect(res.body.partidos.map((p) => p.reservaId)).toEqual([null, null, null]);
    expect(await Partido.countDocuments()).toBe(0);
    expect((await Torneo.findById(res.body.id)).estado).toBe('rechazado');
  });

  test('devuelve el torneo consumido en SPACE (revert)', async () => {
    reservasQueFallan({ 2: pistaOcupada });

    await crear();

    expect(space.revertir).toHaveBeenCalledWith(clubId, 'torneos', 'consumo-1', expect.any(Object));
  });

  test('un 403 de Reservas (antelación o reservas del mes del plan) también rechaza el torneo', async () => {
    reservasQueFallan({ 1: () => new AppError(403, 'PLAN_LIMIT_EXCEEDED', 'Fuera de la antelación del plan') });

    const res = await crear();

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      estado: 'rechazado',
      motivoRechazo: 'No se ha podido reservar el partido 1: Fuera de la antelación del plan (PLAN_LIMIT_EXCEEDED)',
    });
    expect(reservas.borrar).not.toHaveBeenCalled();
  });

  test('si una compensación falla, esa reserva se queda en el torneo para liberarla con DELETE', async () => {
    reservasQueFallan({ 3: pistaOcupada });
    reservas.borrar.mockRejectedValueOnce(reservasCaido()).mockResolvedValue(undefined);

    const res = await crear();

    const [primera] = await reservasCreadas();
    expect(res.status).toBe(201);
    expect(res.body.estado).toBe('rechazado');
    expect(res.body.partidos.map((p) => p.reservaId)).toEqual([primera, null, null]);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(primera));
  });

  test('si SPACE no deja devolver el consumo, el torneo se queda rechazado igualmente', async () => {
    reservasQueFallan({ 1: pistaOcupada });
    space.revertir.mockRejectedValue(new AppError(503, 'SERVICE_UNAVAILABLE', 'SPACE no responde'));

    const res = await crear();

    expect(res.status).toBe(201);
    expect(res.body.estado).toBe('rechazado');
  });
});

describe('Saga crear torneo · Reservas no responde', () => {
  test('503: compensa lo creado y deja el torneo rechazado', async () => {
    reservasQueFallan({ 2: reservasCaido });

    const res = await crear();

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('SERVICE_UNAVAILABLE');
    expect(reservasBorradas()).toEqual(await reservasCreadas());
    const [torneo] = await Torneo.find();
    expect(torneo.estado).toBe('rechazado');
    expect(torneo.motivoRechazo).toBe(
      'No se ha podido reservar el partido 2: El servicio de reservas no está disponible (SERVICE_UNAVAILABLE)',
    );
    expect(space.revertir).toHaveBeenCalled();
  });
});

describe('Saga crear torneo · plan del club (SPACE)', () => {
  test('403 FEATURE_NOT_IN_PLAN si el plan no incluye torneos, sin guardar ni reservar nada', async () => {
    space.consumir.mockResolvedValue({ cabe: false, limite: 0, consumptionId: null });

    const res = await crear();

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FEATURE_NOT_IN_PLAN');
    expect(await Torneo.countDocuments()).toBe(0);
    expect(reservas.crear).not.toHaveBeenCalled();
  });

  test('403 PLAN_LIMIT_EXCEEDED si ya ha gastado los torneos del mes', async () => {
    space.consumir.mockResolvedValue({ cabe: false, limite: 2, consumptionId: null });

    const res = await crear();

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('PLAN_LIMIT_EXCEEDED');
    expect(res.body.details).toEqual([{ field: 'torneosMes', message: 'Tu plan permite 2 torneos al mes y ya los has creado' }]);
  });

  test('503 si SPACE no responde: no se regala el plan', async () => {
    space.consumir.mockRejectedValue(
      new AppError(503, 'SERVICE_UNAVAILABLE', 'SPACE no responde', [{ field: 'dependency', message: 'space' }]),
    );

    const res = await crear();

    expect(res.status).toBe(503);
    expect(await Torneo.countDocuments()).toBe(0);
    expect(reservas.crear).not.toHaveBeenCalled();
  });

  test('400 con datos inválidos sin gastar una consulta a SPACE', async () => {
    const res = await crear(nuevoTorneo({ partidos: [] }));

    expect(res.status).toBe(400);
    expect(space.consumir).not.toHaveBeenCalled();
  });
});

describe('Saga crear torneo · el torneo se borra mientras se reservan sus pistas', () => {
  test('409 CONFLICT: libera las reservas, no deja partidos y devuelve el consumo', async () => {
    reservas.crear.mockImplementation(async (reserva) => {
      if (reservas.crear.mock.calls.length === 3) await Torneo.deleteMany({});
      return { id: newId(), ...reserva };
    });

    const res = await crear();

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CONFLICT');
    expect(reservasBorradas().sort()).toEqual((await reservasCreadas()).sort());
    expect(await Partido.countDocuments()).toBe(0);
    expect(space.revertir).toHaveBeenCalled();
  });
});
