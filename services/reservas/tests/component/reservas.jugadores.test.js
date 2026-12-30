jest.mock('../../src/clients/space', () => require('../helpers/space').planHolgado());
const { createApp } = require('../../src/app');
const { Reserva } = require('../../src/models/Reserva');
const { tokenFor, USERS } = require('../helpers/auth');
const { IDS, enDias, insertar, cliente, fieldsOf, guardarPistas } = require('../helpers/reservas');
const db = require('../helpers/db');

const { anadirJugador } = cliente(createApp());
const { CLUB, OTRA_PISTA, LUCIA, PABLO, ANA } = IDS;
const CLAVE = { 'x-internal-key': process.env.INTERNAL_KEY };
const comoAna = () => tokenFor('jugador', { sub: ANA });

beforeAll(db.connect);
beforeEach(guardarPistas);
afterEach(db.clear);
afterAll(db.disconnect);

describe('POST /api/v1/reservas/:id/jugadores', () => {
  let reserva;
  beforeEach(async () => {
    reserva = await insertar(); // Lucía la crea y juega con Pablo
  });

  describe('el creador añade a otros', () => {
    it('201, Location del jugador y la reserva con él dentro', async () => {
      const res = await anadirJugador(reserva.id, { jugadorId: ANA });

      expect(res.status).toBe(201);
      expect(res.headers.location).toBe(`/api/v1/reservas/${reserva.id}/jugadores/${ANA}`);
      expect(res.body).toMatchObject({ id: reserva.id, jugadores: [LUCIA, PABLO, ANA] });
      expect((await Reserva.findById(reserva.id)).jugadores.map(String)).toEqual([LUCIA, PABLO, ANA]);
    });

    it('aunque la reserva no esté abierta y sin clave interna', async () => {
      expect(reserva.abierta).toBe(false);

      expect((await anadirJugador(reserva.id, { jugadorId: ANA })).status).toBe(201);
    });

    it('un admin_club añade jugadores a la reserva que ha creado sin jugadores (torneos)', async () => {
      const torneo = await insertar({
        jugadorId: USERS.admin_club.sub,
        jugadores: [],
        clubId: CLUB,
        inicio: enDias(3, '10:00'),
        fin: enDias(3, '11:00'),
      });

      const res = await anadirJugador(torneo.id, { jugadorId: LUCIA }, tokenFor('admin_club'));

      expect(res.status).toBe(201);
      expect(res.body.jugadores).toEqual([LUCIA]);
    });
  });

  describe('un jugador se une por su cuenta (desde Partidos)', () => {
    it('201 si está abierta y llega la clave interna', async () => {
      await Reserva.updateOne({ _id: reserva.id }, { abierta: true });

      const res = await anadirJugador(reserva.id, { jugadorId: ANA }, comoAna(), CLAVE);

      expect(res.status).toBe(201);
      expect(res.body.jugadores).toContain(ANA);
    });

    it.each([
      ['la reserva no está abierta', { abierta: false }, CLAVE],
      ['falta la clave interna', { abierta: true }, {}],
      ['la clave interna no es correcta', { abierta: true }, { 'x-internal-key': 'otra' }],
    ])('403 si %s', async (_caso, cambios, cabeceras) => {
      await Reserva.updateOne({ _id: reserva.id }, cambios);

      const res = await anadirJugador(reserva.id, { jugadorId: ANA }, comoAna(), cabeceras);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('FORBIDDEN');
    });

    it('403 si intenta añadir a otro sin ser el creador, aunque esté abierta y con clave', async () => {
      await Reserva.updateOne({ _id: reserva.id }, { abierta: true });
      const otro = '6751a0c2e4b0a1b2c3d4e610';

      expect((await anadirJugador(reserva.id, { jugadorId: otro }, comoAna(), CLAVE)).status).toBe(403);
    });

    it('403 a un admin de otro club', async () => {
      const res = await anadirJugador(reserva.id, { jugadorId: ANA }, tokenFor('admin_club', { clubId: IDS.OTRO_CLUB }));

      expect(res.status).toBe(403);
    });
  });

  describe('errores', () => {
    it.each([
      ['falta jugadorId', {}],
      ['jugadorId no es un id', { jugadorId: 'ana' }],
    ])('400 si %s', async (_caso, body) => {
      const res = await anadirJugador(reserva.id, body);

      expect(res.status).toBe(400);
      expect(fieldsOf(res)).toEqual(['jugadorId']);
    });

    it('404 si la reserva no existe', async () => {
      expect((await anadirJugador('6751a0c2e4b0a1b2c3d4e6ff', { jugadorId: ANA })).status).toBe(404);
    });

    it('409 CONFLICT si el jugador ya está dentro', async () => {
      const res = await anadirJugador(reserva.id, { jugadorId: PABLO });

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ error: 'CONFLICT', message: 'El jugador ya está en la reserva' });
    });

    it('409 CONFLICT si ya tiene 4 jugadores', async () => {
      const llena = await insertar({
        pistaId: OTRA_PISTA,
        jugadores: [LUCIA, PABLO, '6751a0c2e4b0a1b2c3d4e611', '6751a0c2e4b0a1b2c3d4e612'],
      });

      const res = await anadirJugador(llena.id, { jugadorId: ANA });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('La reserva ya tiene 4 jugadores');
    });

    it('409 CONFLICT si el jugador tiene otra reserva confirmada a esa hora', async () => {
      await insertar({ pistaId: OTRA_PISTA, jugadorId: ANA, jugadores: [ANA], inicio: enDias(2, '19:00'), fin: enDias(2, '20:00') });

      const res = await anadirJugador(reserva.id, { jugadorId: ANA });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('El jugador ya tiene otra reserva a esa hora');
    });

    it('no cuenta una reserva cancelada del jugador a esa hora', async () => {
      await insertar({ pistaId: OTRA_PISTA, jugadorId: ANA, jugadores: [ANA], estado: 'cancelada' });

      expect((await anadirJugador(reserva.id, { jugadorId: ANA })).status).toBe(201);
    });

    it('409 INVALID_STATE si la reserva está cancelada', async () => {
      await Reserva.updateOne({ _id: reserva.id }, { estado: 'cancelada' });

      const res = await anadirJugador(reserva.id, { jugadorId: ANA });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('INVALID_STATE');
    });

    it('409 INVALID_STATE si la reserva ya ha empezado', async () => {
      const pasada = await insertar({ pistaId: OTRA_PISTA, inicio: enDias(-1, '18:00'), fin: enDias(-1, '19:30') });

      const res = await anadirJugador(pasada.id, { jugadorId: ANA });

      expect(res.body).toMatchObject({ error: 'INVALID_STATE', message: 'La reserva ya ha empezado' });
    });

    it('dos altas a la vez del último hueco: entra una y la otra da 409', async () => {
      const tres = await insertar({ pistaId: OTRA_PISTA, jugadores: [LUCIA, PABLO, '6751a0c2e4b0a1b2c3d4e611'] });

      const respuestas = await Promise.all([
        anadirJugador(tres.id, { jugadorId: ANA }),
        anadirJugador(tres.id, { jugadorId: '6751a0c2e4b0a1b2c3d4e612' }),
      ]);

      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
      expect((await Reserva.findById(tres.id)).jugadores).toHaveLength(4);
    });
  });
});
