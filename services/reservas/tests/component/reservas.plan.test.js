// Límites del plan del club de la pista (SPACE simulado): antelación y reservas al mes.
jest.mock('../../src/events/publisher', () => ({ publicar: jest.fn().mockResolvedValue(true) }));
jest.mock('../../src/clients/space', () => require('../helpers/space').planHolgado());

const request = require('supertest');
const { createApp } = require('../../src/app');
const { RespuestaError } = require('../../src/clients/http');
const space = require('../../src/clients/space');
const { Reserva } = require('../../src/models/Reserva');
const { planHolgado } = require('../helpers/space');
const { tokenFor } = require('../helpers/auth');
const { IDS, enDias, cuerpo, insertar, cliente, guardarPistas } = require('../helpers/reservas');
const db = require('../helpers/db');

const { crear, actualizar } = cliente(createApp());
const { CLUB } = IDS;
const LLENO = { cabe: false, limite: 100 };

beforeAll(db.connect);
beforeEach(async () => {
  Object.entries(planHolgado()).forEach(([nombre, fn]) => space[nombre].mockReset().mockImplementation(fn));
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await guardarPistas();
});
afterEach(async () => {
  jest.restoreAllMocks();
  await db.clear();
});
afterAll(db.disconnect);

const enDiasDe = (dias) => cuerpo({ inicio: enDias(dias, '10:00'), fin: enDias(dias, '11:00') });

describe('POST /api/v1/reservas · antelación del plan', () => {
  it('lee la antelación del plan del club de la pista', async () => {
    space.limite.mockResolvedValue(3);

    expect((await crear(enDiasDe(2))).status).toBe(201);
    expect(space.limite).toHaveBeenCalledWith(CLUB, 'antelacionDias');
  });

  it('devuelve 403 PLAN_LIMIT_EXCEEDED si la reserva va más allá y no consume cupo', async () => {
    space.limite.mockResolvedValue(3);

    const res = await crear(enDiasDe(5));

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: 'PLAN_LIMIT_EXCEEDED', details: [{ field: 'antelacionDias', message: '3' }] });
    expect(space.consumir).not.toHaveBeenCalled();
  });

  it('devuelve 503 (dependency: space) si SPACE no responde', async () => {
    space.limite.mockRejectedValue(new Error('Breaker is open'));

    const res = await crear(enDiasDe(2));

    expect(res.status).toBe(503);
    expect(res.body.details).toEqual([{ field: 'dependency', message: 'space' }]);
  });

  it('comprueba los permisos antes que el plan (403 FORBIDDEN, sin llamar a SPACE)', async () => {
    const res = await crear(cuerpo({ clubId: IDS.OTRO_CLUB, pistaId: IDS.PISTA_OTRO_CLUB }), tokenFor('admin_club'));

    expect(res.body.error).toBe('FORBIDDEN');
    expect(space.limite).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/reservas · reservas al mes', () => {
  it('consume 1 de reservasMes del club al guardar', async () => {
    expect((await crear(enDiasDe(2))).status).toBe(201);
    expect(space.consumir).toHaveBeenCalledWith(CLUB, 'reservasOnline', 'reservasMes');
    expect(space.revertir).not.toHaveBeenCalled();
  });

  it('devuelve 403 PLAN_LIMIT_EXCEEDED si el club ha gastado el cupo y no guarda nada', async () => {
    space.consumir.mockResolvedValue(LLENO);

    const res = await crear(enDiasDe(2));

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: 'PLAN_LIMIT_EXCEEDED', details: [{ field: 'reservasMes', message: '100/100' }] });
    expect(res.body.message).toMatch(/100 reservas este mes/);
    expect(await Reserva.countDocuments()).toBe(0);
  });

  it('no consume si la reserva no es válida o choca (400 / 409 antes que el cupo)', async () => {
    space.consumir.mockResolvedValue(LLENO);
    await insertar({ inicio: enDias(2, '10:00'), fin: enDias(2, '11:00') });

    expect((await crear(enDiasDe(2))).body.error).toBe('PISTA_OCUPADA');
    expect((await crear(cuerpo({ inicio: enDias(-1, '10:00'), fin: enDias(-1, '11:00') }))).status).toBe(400);
    expect(space.consumir).not.toHaveBeenCalled();
  });

  it.each([
    ['fin no es posterior a inicio', { fin: enDias(2, '09:00') }, 'fin'],
    ['hay más de 4 jugadores', { jugadores: [IDS.PABLO, IDS.ANA, '6751a0c2e4b0a1b2c3d4e604', '6751a0c2e4b0a1b2c3d4e605'] }, 'jugadores'],
  ])('si %s (regla del modelo) da 400 sin consumir cupo', async (_, cambios, campo) => {
    const res = await crear({ ...enDiasDe(2), ...cambios });

    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.field)).toEqual([campo]);
    expect(space.consumir).not.toHaveBeenCalled();
  });

  it('devuelve 503 y no guarda si SPACE no responde al consumir', async () => {
    space.consumir.mockRejectedValue(new Error('SPACE respondió 500'));

    const res = await crear(enDiasDe(2));

    expect(res.status).toBe(503);
    expect(await Reserva.countDocuments()).toBe(0);
  });

  it('revierte el consumo si falla al guardar', async () => {
    jest.spyOn(Reserva.prototype, 'save').mockRejectedValue(new Error('Mongo caído'));

    const res = await crear(enDiasDe(2));

    expect(res.status).toBe(500);
    expect(space.revertir).toHaveBeenCalledWith(CLUB, 'reservasOnline', 'consumo-1');
  });

  it('si tampoco se puede revertir, responde con el error original', async () => {
    jest.spyOn(Reserva.prototype, 'save').mockRejectedValue(new Error('Mongo caído'));
    space.revertir.mockRejectedValue(new Error('SPACE respondió 503'));

    const res = await crear(enDiasDe(2));

    expect(res.status).toBe(500);
    expect(res.body.error).toBe('INTERNAL_ERROR');
  });
});

describe('PUT /api/v1/reservas/:id · plan', () => {
  const put = (reserva, cambios = {}) => ({
    inicio: reserva.inicio.toISOString(), fin: reserva.fin.toISOString(), estado: 'confirmada', abierta: false, ...cambios,
  });

  it('devuelve 403 si la nueva hora va más allá de la antelación del plan', async () => {
    const reserva = await insertar();
    space.limite.mockResolvedValue(3);

    const res = await actualizar(reserva.id, put(reserva, { inicio: enDias(5, '10:00'), fin: enDias(5, '11:00') }));

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('PLAN_LIMIT_EXCEEDED');
  });

  it('cambiar la hora no consume cupo', async () => {
    const reserva = await insertar();

    const res = await actualizar(reserva.id, put(reserva, { inicio: enDias(3, '10:00'), fin: enDias(3, '11:00') }));

    expect(res.status).toBe(200);
    expect(space.consumir).not.toHaveBeenCalled();
  });

  it('sin cambiar la hora no llama a SPACE (abrir o cancelar funcionan con SPACE caído)', async () => {
    const reserva = await insertar();
    space.limite.mockRejectedValue(new Error('Breaker is open'));

    expect((await actualizar(reserva.id, put(reserva, { abierta: true }))).status).toBe(200);
    expect((await actualizar(reserva.id, put(reserva, { estado: 'cancelada' }))).status).toBe(200);
    expect(space.limite).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/reservas/condiciones', () => {
  const app = createApp();
  const condiciones = (clubId) =>
    request(app).get('/api/v1/reservas/condiciones').query(clubId ? { clubId } : {}).set('Authorization', `Bearer ${tokenFor('jugador')}`);

  it('devuelve la antelación y la lluvia del plan del club, leídas de SPACE', async () => {
    space.limite.mockResolvedValue(7);
    space.tieneCancelacionLluvia.mockResolvedValue(true);

    const res = await condiciones(CLUB);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clubId: CLUB, antelacionDias: 7, cancelacionLluvia: true });
    expect(space.limite).toHaveBeenCalledWith(CLUB, 'antelacionDias');
  });

  it('devuelve 400 si falta el clubId o no es un id', async () => {
    expect((await condiciones()).status).toBe(400);
    expect((await condiciones('abc')).status).toBe(400);
  });

  it('devuelve 404 si SPACE no conoce el club', async () => {
    space.limite.mockRejectedValue(new RespuestaError('SPACE', 404));

    expect((await condiciones(CLUB)).status).toBe(404);
  });

  it('devuelve 503 (dependency: space) si SPACE no responde', async () => {
    space.tieneCancelacionLluvia.mockRejectedValue(new Error('Breaker is open'));

    const res = await condiciones(CLUB);

    expect(res.status).toBe(503);
    expect(res.body.details).toEqual([{ field: 'dependency', message: 'space' }]);
  });
});
