jest.mock('../../src/events/publisher', () => ({ publicar: jest.fn().mockResolvedValue(true) }));
jest.mock('../../src/clients/space', () => require('../helpers/space').planHolgado());

const { createApp } = require('../../src/app');
const { Reserva } = require('../../src/models/Reserva');
const { tokenFor, USERS } = require('../helpers/auth');
const { IDS, enDias, cuerpo, insertar, cliente, fieldsOf, guardarPistas } = require('../helpers/reservas');
const db = require('../helpers/db');

const { crear, eliminar } = cliente(createApp());
const { CLUB, OTRO_CLUB, PISTA, OTRA_PISTA, LUCIA, PABLO } = IDS;

beforeAll(db.connect);
beforeEach(guardarPistas);
afterEach(db.clear);
afterAll(db.disconnect);

describe('POST /api/v1/reservas', () => {
  it('crea la reserva confirmada: 201, Location y el creador como jugador', async () => {
    const res = await crear(cuerpo());

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/v1/reservas/${res.body.id}`);
    expect(res.body).toMatchObject({
      clubId: CLUB,
      pistaId: PISTA,
      jugadorId: LUCIA,
      jugadores: [LUCIA, PABLO],
      estado: 'confirmada',
      abierta: false,
      inicio: cuerpo().inicio,
    });
    expect(await Reserva.exists({ _id: res.body.id })).toBeTruthy();
  });

  it('no repite al creador si ya viene en jugadores', async () => {
    const res = await crear(cuerpo({ jugadores: [PABLO, LUCIA] }));

    expect(res.body.jugadores).toEqual([PABLO, LUCIA]);
  });

  it('ignora los campos que calcula el servidor o que solo cambia el PUT (jugadorId, estado, precio, abierta)', async () => {
    const res = await crear(cuerpo({ jugadorId: PABLO, estado: 'cancelada', precio: 0, abierta: true }));

    expect(res.status).toBe(201);
    // 1 h 30 min a 20 €/h: el precio lo calcula el servidor, no el 0 que venía.
    expect(res.body).toMatchObject({ jugadorId: LUCIA, estado: 'confirmada', abierta: false, precio: 30 });
  });

  it('deja que un admin_club cree reservas en su club sin añadirse como jugador', async () => {
    const res = await crear(cuerpo({ jugadores: [LUCIA, PABLO] }), tokenFor('admin_club'));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ jugadorId: USERS.admin_club.sub, jugadores: [LUCIA, PABLO] });
  });

  it('deja que un admin_club cree una reserva sin jugadores (saga de torneos)', async () => {
    const sinJugadores = cuerpo({ jugadores: undefined });
    const res = await crear(sinJugadores, tokenFor('admin_club'));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ jugadorId: USERS.admin_club.sub, jugadores: [] });
  });

  it('a un jugador que no manda jugadores lo añade a él solo', async () => {
    const sinJugadores = cuerpo({ jugadores: undefined });
    const res = await crear(sinJugadores);

    expect(res.status).toBe(201);
    expect(res.body.jugadores).toEqual([LUCIA]);
  });

  it('devuelve 403 si un admin_club reserva en otro club', async () => {
    const res = await crear(cuerpo({ clubId: OTRO_CLUB, pistaId: IDS.PISTA_OTRO_CLUB }), tokenFor('admin_club'));

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
  });

  it('a un admin con un clubId mal formado le da 400, no 403 (se valida antes)', async () => {
    const res = await crear(cuerpo({ clubId: 'abc' }), tokenFor('admin_club'));

    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual(['clubId']);
  });

  it('devuelve 400 con todos los campos que faltan', async () => {
    const res = await crear({});

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(fieldsOf(res)).toEqual(['clubId', 'fin', 'inicio', 'pistaId']);
  });

  it.each([
    ['clubId', { clubId: 'abc' }],
    ['pistaId', { pistaId: 123 }],
    ['inicio', { inicio: '2026-12-20 18:00' }],
    ['fin', { fin: '2026-12-20T19:30:00' }],
    ['jugadores', { jugadores: 'no-es-una-lista' }],
    ['jugadores[0]', { jugadores: ['no-es-un-id'] }],
  ])('devuelve 400 si %s tiene un formato incorrecto', async (campo, cambios) => {
    const res = await crear(cuerpo(cambios));

    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual([campo]);
  });

  it('devuelve 400 si inicio ya ha pasado', async () => {
    const res = await crear(cuerpo({ inicio: enDias(-1, '18:00'), fin: enDias(-1, '19:00') }));

    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ field: 'inicio', message: 'Debe ser una fecha futura' }]);
  });

  it('devuelve 400 si fin no es posterior a inicio (regla del modelo)', async () => {
    const res = await crear(cuerpo({ fin: enDias(2, '17:00') }));

    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual(['fin']);
  });

  it('devuelve 400 si hay más de 4 jugadores en total', async () => {
    const otros = ['6751a0c2e4b0a1b2c3d4e603', '6751a0c2e4b0a1b2c3d4e604', '6751a0c2e4b0a1b2c3d4e605'];
    const res = await crear(cuerpo({ jugadores: [PABLO, ...otros] }));

    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual(['jugadores']);
  });

  it('devuelve 409 CONFLICT si un compañero tiene otra reserva confirmada a esa hora', async () => {
    await insertar({ pistaId: OTRA_PISTA, jugadorId: PABLO, jugadores: [PABLO], inicio: enDias(2, '19:00'), fin: enDias(2, '20:00') });

    const res = await crear(cuerpo());

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'CONFLICT', message: 'Alguno de los jugadores ya tiene otra reserva a esa hora' });
    expect(await Reserva.countDocuments()).toBe(1);
  });

  it('devuelve 409 CONFLICT si quien reserva ya juega en otra pista a esa hora', async () => {
    await insertar({ pistaId: OTRA_PISTA });

    const sinCompaneros = cuerpo({ jugadores: undefined });
    const res = await crear(sinCompaneros);

    expect(res.status).toBe(409);
    expect(res.body.message).toBe('El jugador ya tiene otra reserva a esa hora');
  });

  it('no cuenta las reservas canceladas de los jugadores', async () => {
    await insertar({ pistaId: OTRA_PISTA, estado: 'cancelada' });

    expect((await crear(cuerpo())).status).toBe(201);
  });

  it('devuelve 409 PISTA_OCUPADA si se solapa con otra reserva confirmada', async () => {
    await crear(cuerpo());

    const res = await crear(cuerpo({ inicio: enDias(2, '19:00'), fin: enDias(2, '20:00') }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('PISTA_OCUPADA');
  });

  // La segunda la hace Ana, sola: Lucía y Pablo no pueden jugar dos reservas a la misma hora.
  it.each([
    ['justo a continuación de otra', { inicio: enDias(2, '19:30'), fin: enDias(2, '21:00') }],
    ['a la misma hora en otra pista', { pistaId: OTRA_PISTA }],
  ])('permite reservar %s', async (_caso, cambios) => {
    await crear(cuerpo());

    const deAna = cuerpo({ jugadores: [], ...cambios });
    expect((await crear(deAna, tokenFor('jugador', { sub: IDS.ANA }))).status).toBe(201);
  });

  it('permite reservar encima de una reserva cancelada', async () => {
    const { body } = await crear(cuerpo());
    await Reserva.updateOne({ _id: body.id }, { estado: 'cancelada' });

    expect((await crear(cuerpo())).status).toBe(201);
  });
});

describe('DELETE /api/v1/reservas/:id', () => {
  let reservaId;

  beforeEach(async () => {
    reservaId = (await crear(cuerpo())).body.id;
  });

  it('el creador la borra: 204 y deja de existir', async () => {
    const res = await eliminar(reservaId);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(await Reserva.exists({ _id: reservaId })).toBeNull();
  });

  it('el admin_club del club la borra (compensación de la saga)', async () => {
    expect((await eliminar(reservaId, tokenFor('admin_club'))).status).toBe(204);
  });

  it('devuelve 403 a otro jugador, aunque juegue en la reserva', async () => {
    const res = await eliminar(reservaId, tokenFor('jugador', { sub: PABLO }));

    expect(res.status).toBe(403);
    expect(await Reserva.exists({ _id: reservaId })).toBeTruthy();
  });

  it('devuelve 403 al admin de otro club', async () => {
    const res = await eliminar(reservaId, tokenFor('admin_club', { clubId: OTRO_CLUB }));

    expect(res.status).toBe(403);
  });

  it('devuelve 404 si no existe (también si ya se había borrado)', async () => {
    await eliminar(reservaId);

    const res = await eliminar(reservaId);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });

  it('devuelve 400 INVALID_ID si el id está mal formado', async () => {
    const res = await eliminar('abc');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_ID');
  });
});
