jest.mock('../../src/clients/space', () => require('../helpers/space').planHolgado());
const { createApp } = require('../../src/app');
const { Reserva } = require('../../src/models/Reserva');
const { tokenFor } = require('../helpers/auth');
const { IDS, insertar, cliente, guardarPistas } = require('../helpers/reservas');
const db = require('../helpers/db');

const { quitarJugador } = cliente(createApp());
const { OTRO_CLUB, LUCIA, PABLO, ANA } = IDS;
const como = (sub) => tokenFor('jugador', { sub });
const jugadoresDe = async (id) => (await Reserva.findById(id)).jugadores.map(String);

beforeAll(db.connect);
beforeEach(guardarPistas);
afterEach(db.clear);
afterAll(db.disconnect);

describe('DELETE /api/v1/reservas/:id/jugadores/:jugadorId', () => {
  let reserva;
  beforeEach(async () => {
    reserva = await insertar({ jugadores: [LUCIA, PABLO, ANA] }); // la creó Lucía
  });

  it.each([
    ['un jugador se quita a sí mismo', () => como(PABLO)],
    ['el creador quita a otro', () => como(LUCIA)],
    ['el admin del club quita a otro', () => tokenFor('admin_club')],
  ])('204: %s', async (_caso, token) => {
    const res = await quitarJugador(reserva.id, PABLO, token());

    expect(res.status).toBe(204);
    expect(await jugadoresDe(reserva.id)).toEqual([LUCIA, ANA]);
  });

  it('funciona aunque la reserva no esté abierta y sin clave interna', async () => {
    expect(reserva.abierta).toBe(false);

    expect((await quitarJugador(reserva.id, ANA, como(ANA))).status).toBe(204);
  });

  it.each([
    ['otro jugador de la reserva quita a otro', () => como(ANA)],
    ['quien no está en la reserva', () => como('6751a0c2e4b0a1b2c3d4e610')],
    ['el admin de otro club', () => tokenFor('admin_club', { clubId: OTRO_CLUB })],
  ])('403 si %s', async (_caso, token) => {
    const res = await quitarJugador(reserva.id, PABLO, token());

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
    expect(await jugadoresDe(reserva.id)).toContain(PABLO);
  });

  it('409 CONFLICT si el creador intenta salirse de su reserva', async () => {
    const res = await quitarJugador(reserva.id, LUCIA, como(LUCIA));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CONFLICT');
    expect(await jugadoresDe(reserva.id)).toContain(LUCIA);
  });

  it('409 CONFLICT también si el admin intenta quitar al creador', async () => {
    expect((await quitarJugador(reserva.id, LUCIA, tokenFor('admin_club'))).status).toBe(409);
  });

  it('404 si el jugador no está en la reserva', async () => {
    const otro = '6751a0c2e4b0a1b2c3d4e610';
    const res = await quitarJugador(reserva.id, otro, como(otro));

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('El jugador no está en la reserva');
  });

  it('404 si la reserva no existe', async () => {
    expect((await quitarJugador('6751a0c2e4b0a1b2c3d4e6ff', PABLO, como(PABLO))).status).toBe(404);
  });

  it('400 INVALID_ID si el id del jugador está mal formado', async () => {
    const res = await quitarJugador(reserva.id, 'pablo', como(PABLO));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_ID');
  });

  it('dos bajas a la vez del mismo jugador: una da 204 y la otra 404', async () => {
    const respuestas = await Promise.all([quitarJugador(reserva.id, PABLO, como(PABLO)), quitarJugador(reserva.id, PABLO, como(LUCIA))]);

    expect(respuestas.map((r) => r.status).sort()).toEqual([204, 404]);
    expect(await jugadoresDe(reserva.id)).toEqual([LUCIA, ANA]);
  });
});
