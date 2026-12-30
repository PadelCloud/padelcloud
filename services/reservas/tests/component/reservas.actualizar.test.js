jest.mock('../../src/events/publisher', () => ({ publicar: jest.fn().mockResolvedValue(true) }));
jest.mock('../../src/clients/space', () => require('../helpers/space').planHolgado());

const { createApp } = require('../../src/app');
const { Reserva } = require('../../src/models/Reserva');
const { tokenFor } = require('../helpers/auth');
const { IDS, enDias, insertar, cliente, fieldsOf, guardarPistas } = require('../helpers/reservas');
const db = require('../helpers/db');

const { actualizar } = cliente(createApp());
const { OTRO_CLUB, OTRA_PISTA, LUCIA, PABLO, ANA } = IDS;

beforeAll(db.connect);
beforeEach(guardarPistas);
afterEach(db.clear);
afterAll(db.disconnect);

// Cuerpo de PUT: la reserva completa con los campos editables.
const put = (reserva, cambios = {}) => ({
  inicio: reserva.inicio.toISOString(),
  fin: reserva.fin.toISOString(),
  estado: 'confirmada',
  abierta: false,
  ...cambios,
});

describe('PUT /api/v1/reservas/:id', () => {
  let reserva;
  beforeEach(async () => {
    reserva = await insertar();
  });

  it('cancela la reserva sin borrarla: 200 y estado cancelada', async () => {
    const res = await actualizar(reserva.id, put(reserva, { estado: 'cancelada' }));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: reserva.id, estado: 'cancelada' });
    expect((await Reserva.findById(reserva.id)).estado).toBe('cancelada');
  });

  it('cambia la hora si la pista está libre', async () => {
    const res = await actualizar(reserva.id, put(reserva, { inicio: enDias(2, '20:00'), fin: enDias(2, '21:30') }));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ inicio: enDias(2, '20:00'), fin: enDias(2, '21:30'), estado: 'confirmada' });
  });

  it('permite mover la reserva solapándose consigo misma', async () => {
    const res = await actualizar(reserva.id, put(reserva, { inicio: enDias(2, '18:30'), fin: enDias(2, '20:00') }));

    expect(res.status).toBe(200);
  });

  it('devuelve 409 PISTA_OCUPADA si la nueva hora choca con otra reserva', async () => {
    await insertar({ inicio: enDias(2, '20:00'), fin: enDias(2, '21:30'), jugadorId: ANA, jugadores: [ANA] });

    const res = await actualizar(reserva.id, put(reserva, { inicio: enDias(2, '20:00'), fin: enDias(2, '21:30') }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('PISTA_OCUPADA');
  });

  it('devuelve 409 CONFLICT si a la nueva hora un jugador tiene otra reserva', async () => {
    await insertar({ pistaId: OTRA_PISTA, jugadorId: ANA, jugadores: [ANA, PABLO], inicio: enDias(2, '20:00'), fin: enDias(2, '21:00') });

    const res = await actualizar(reserva.id, put(reserva, { inicio: enDias(2, '20:00'), fin: enDias(2, '21:30') }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CONFLICT');
  });

  it('abre la reserva a otros jugadores y la vuelve a cerrar', async () => {
    const abierta = await actualizar(reserva.id, put(reserva, { abierta: true }));

    expect(abierta.status).toBe(200);
    expect(abierta.body.abierta).toBe(true);

    const cerrada = await actualizar(reserva.id, put(reserva, { abierta: false }));

    expect(cerrada.body).toMatchObject({ abierta: false, jugadores: [LUCIA, PABLO] });
    expect((await Reserva.findById(reserva.id)).abierta).toBe(false);
  });

  it('el admin del club puede abrirla', async () => {
    const res = await actualizar(reserva.id, put(reserva, { abierta: true }), tokenFor('admin_club'));

    expect(res.status).toBe(200);
    expect(res.body.abierta).toBe(true);
  });

  it.each([
    ['falta', { abierta: undefined }],
    ['no es un booleano', { abierta: 'si' }],
  ])('devuelve 400 si abierta %s (PUT reemplaza: es obligatorio)', async (_caso, cambios) => {
    const res = await actualizar(reserva.id, put(reserva, cambios));

    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual(['abierta']);
  });

  it('no cambia los jugadores aunque vengan en el cuerpo', async () => {
    const res = await actualizar(reserva.id, put(reserva, { jugadores: [ANA] }));

    expect(res.body.jugadores).toEqual([LUCIA, PABLO]);
  });

  it('el admin del club puede cancelarla', async () => {
    expect((await actualizar(reserva.id, put(reserva, { estado: 'cancelada' }), tokenFor('admin_club'))).status).toBe(200);
  });

  it.each([
    ['un jugador añadido (si no puede ir, se sale)', () => tokenFor('jugador', { sub: PABLO })],
    ['quien no juega en ella', () => tokenFor('jugador', { sub: ANA })],
    ['el admin de otro club', () => tokenFor('admin_club', { clubId: OTRO_CLUB })],
  ])('devuelve 403 a %s', async (_quien, token) => {
    expect((await actualizar(reserva.id, put(reserva, { estado: 'cancelada' }), token())).status).toBe(403);
  });

  it('devuelve 409 INVALID_STATE si ya estaba cancelada', async () => {
    await Reserva.updateOne({ _id: reserva.id }, { estado: 'cancelada' });

    const res = await actualizar(reserva.id, put(reserva, { estado: 'confirmada' }));

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'INVALID_STATE', message: 'La reserva ya está cancelada' });
  });

  it('devuelve 409 INVALID_STATE si la reserva ya ha empezado', async () => {
    const pasada = await insertar({ inicio: enDias(-1, '18:00'), fin: enDias(-1, '19:30'), pistaId: OTRA_PISTA });

    const res = await actualizar(pasada.id, put(pasada, { estado: 'cancelada' }));

    expect(res.body).toMatchObject({ error: 'INVALID_STATE', message: 'La reserva ya ha empezado' });
  });

  it('devuelve 400 si se intenta poner cancelada_lluvia (solo la pone el job)', async () => {
    const res = await actualizar(reserva.id, put(reserva, { estado: 'cancelada_lluvia' }));

    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual(['estado']);
  });

  it('devuelve 400 si faltan campos (PUT reemplaza: hay que mandarlos todos)', async () => {
    const res = await actualizar(reserva.id, { estado: 'cancelada' });

    expect(fieldsOf(res)).toEqual(['abierta', 'fin', 'inicio']);
  });

  it('devuelve 400 si la nueva hora ya ha pasado o fin no es posterior a inicio', async () => {
    expect(fieldsOf(await actualizar(reserva.id, put(reserva, { inicio: enDias(-1, '10:00'), fin: enDias(-1, '11:00') })))).toEqual(['inicio']);
    expect(fieldsOf(await actualizar(reserva.id, put(reserva, { fin: enDias(2, '17:00') })))).toEqual(['fin']);
  });

  it('devuelve 404 si no existe, antes de validar el cuerpo', async () => {
    expect((await actualizar('6751a0c2e4b0a1b2c3d4e6ff', {})).status).toBe(404);
  });

  it('valida el cuerpo antes de comprobar permisos (400, no 403)', async () => {
    const res = await actualizar(reserva.id, {}, tokenFor('jugador', { sub: ANA }));

    expect(res.status).toBe(400);
  });
});
