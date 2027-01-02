const request = require('supertest');
const app = require('../../src/app');
const Torneo = require('../../src/models/torneo');
const Partido = require('../../src/models/partido');
const AppError = require('../../src/errors/AppError');
const reservas = require('../../src/clients/reservas');
const space = require('../../src/clients/space');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { tokenAdmin, newId } = require('../helpers/tokens');
const { nuevoTorneo, partidoDelCuadro } = require('../helpers/torneos');
const { register } = require('../../src/middlewares/metrics');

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

  test('cada Partido lleva el inicio de su reserva', async () => {
    const body = nuevoTorneo();

    const res = await crear(body);

    const partidos = await Partido.find({ torneoId: res.body.id });
    const inicioPorReserva = Object.fromEntries(partidos.map((p) => [String(p.reservaId), p.inicio.toISOString()]));
    expect(res.body.partidos.map((p) => inicioPorReserva[p.reservaId])).toEqual(body.partidos.map((p) => p.inicio));
  });

  test('consume 1 de torneosMes en SPACE para el club del admin y no lo devuelve', async () => {
    await crear();

    expect(space.consumir).toHaveBeenCalledWith(clubId, 'torneos', 'torneosMes', expect.any(Object));
    expect(space.revertir).not.toHaveBeenCalled();
  });
});

/** Un cuadro de `n` partidos de 1 h seguidos, desde las 8:00. */
const cuadroDe = (n) => nuevoTorneo({ partidos: Array.from({ length: n }, (_, i) => partidoDelCuadro(8 + i)) });

describe('Saga crear torneo · reservas en paralelo', () => {
  test('reserva como mucho 4 partidos a la vez y los apunta todos en su sitio', async () => {
    let enCurso = 0;
    let maximo = 0;
    reservas.crear.mockImplementation(async (reserva) => {
      enCurso += 1;
      maximo = Math.max(maximo, enCurso);
      await new Promise((resolve) => setTimeout(resolve, 20));
      enCurso -= 1;
      return { id: newId(), ...reserva };
    });
    const body = cuadroDe(7);

    const res = await crear(body);

    expect(res.status).toBe(201);
    expect(res.body.estado).toBe('confirmado');
    expect(maximo).toBe(4);
    const ids = await reservasCreadas();
    const idPorInicio = new Map(reservas.crear.mock.calls.map(([{ inicio }], i) => [inicio, ids[i]]));
    expect(res.body.partidos.map((p) => p.reservaId)).toEqual(body.partidos.map(({ inicio }) => idPorInicio.get(inicio)));
  });

  test('si falla una, no pide más reservas y libera las que ya estaban en marcha', async () => {
    reservasQueFallan({ 1: pistaOcupada });

    const res = await crear(cuadroDe(8));

    expect(res.status).toBe(201);
    expect(res.body.estado).toBe('rechazado');
    expect(reservas.crear).toHaveBeenCalledTimes(4);
    expect(reservasBorradas().sort()).toEqual((await reservasCreadas()).sort());
    expect(res.body.partidos.every((p) => p.reservaId === null)).toBe(true);
  });

  test('si fallan varias, el motivo es el del primer partido del cuadro que ha fallado', async () => {
    reservasQueFallan({ 2: pistaOcupada, 4: () => new AppError(404, 'NOT_FOUND', 'La pista no existe') });

    const res = await crear(cuadroDe(4));

    expect(res.body.motivoRechazo).toBe('No se ha podido reservar el partido 2: La pista está ocupada a esa hora (PISTA_OCUPADA)');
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
    expect(reservasBorradas().sort()).toEqual((await reservasCreadas()).sort());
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

  test('409 CONFLICT si se borra mientras se compensa: devuelve igualmente el consumo de SPACE', async () => {
    reservasQueFallan({ 3: pistaOcupada });
    reservas.borrar.mockImplementation(async () => {
      await Torneo.deleteMany({});
    });

    const res = await crear();

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CONFLICT');
    expect(reservasBorradas().sort()).toEqual((await reservasCreadas()).sort());
    expect(space.revertir).toHaveBeenCalledWith(clubId, 'torneos', 'consumo-1', expect.any(Object));
  });
});

describe('Saga crear torneo · métricas', () => {
  const sagas = async (resultado) => {
    const { values } = await register.getSingleMetric('torneos_saga_total').get();
    return values.find((v) => v.labels.resultado === resultado)?.value;
  };

  /** Cuánto sube cada resultado de `torneos_saga_total` con una petición. */
  async function cuentaCon(peticion) {
    const resultados = ['confirmado', 'rechazado', 'sin_plan', 'borrado', 'error'];
    const antes = await Promise.all(resultados.map(sagas));
    await peticion();
    const despues = await Promise.all(resultados.map(sagas));
    return Object.fromEntries(resultados.map((r, i) => [r, despues[i] - antes[i]]).filter(([, n]) => n !== 0));
  }

  test('las series existen a 0 desde el arranque', async () => {
    for (const resultado of ['confirmado', 'rechazado', 'sin_plan', 'borrado', 'error']) {
      expect(await sagas(resultado)).toEqual(expect.any(Number));
    }
  });

  test.each([
    ['confirmado', () => {}],
    ['rechazado', () => reservasQueFallan({ 2: pistaOcupada })],
    ['error', () => reservasQueFallan({ 2: reservasCaido })],
    ['sin_plan', () => space.consumir.mockResolvedValue({ cabe: false, limite: 0, consumptionId: null })],
    [
      'borrado',
      () =>
        reservas.crear.mockImplementation(async (reserva) => {
          await Torneo.deleteMany({});
          return { id: newId(), ...reserva };
        }),
    ],
  ])('cuenta una saga %s', async (resultado, preparar) => {
    preparar();

    expect(await cuentaCon(() => crear())).toEqual({ [resultado]: 1 });
  });

  test('unos datos inválidos no cuentan como saga', async () => {
    expect(await cuentaCon(() => crear(nuevoTorneo({ partidos: [] })))).toEqual({});
  });
});
