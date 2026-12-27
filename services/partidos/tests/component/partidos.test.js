const request = require('supertest');
const app = require('../../src/app');
const Partido = require('../../src/models/partido');
const AppError = require('../../src/errors/AppError');
const reservas = require('../../src/clients/reservas');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { tokenJugador, tokenAdmin, newId } = require('../helpers/tokens');

// Reservas se mockea entero: aquí se prueba la lógica de Partidos, no el cliente HTTP (eso va en tests/unit).
jest.mock('../../src/clients/reservas');

const API = '/api/v1/partidos';
const EN_DOS_DIAS = new Date(Date.now() + 2 * 24 * 3600 * 1000);

const reservasCaido = () => new AppError(503, 'SERVICE_UNAVAILABLE', 'El servicio de reservas no está disponible');

/** Reserva como la devuelve Reservas: del organizador, confirmada y sin empezar. */
function reservaDe(organizadorId, cambios = {}) {
  return {
    id: newId(),
    clubId: newId(),
    pistaId: newId(),
    jugadorId: organizadorId,
    jugadores: [organizadorId],
    inicio: EN_DOS_DIAS.toISOString(),
    fin: new Date(EN_DOS_DIAS.getTime() + 3600 * 1000).toISOString(),
    estado: 'confirmada',
    abierta: false,
    precio: 24,
    ...cambios,
  };
}

/** Partido ya guardado, sin pasar por Reservas. */
function guardarPartido(cambios = {}) {
  const organizadorId = cambios.organizadorId ?? newId();
  return Partido.create({
    reservaId: newId(),
    clubId: newId(),
    organizadorId,
    jugadores: [organizadorId],
    jugadoresReserva: [organizadorId],
    ...cambios,
  });
}

const abrir = (token, body) => request(app).post(API).set('Authorization', `Bearer ${token}`).send(body);
const borrar = (token, id) => request(app).delete(`${API}/${id}`).set('Authorization', `Bearer ${token}`);
const listar = (token, query = '') => request(app).get(`${API}${query}`).set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  await connectDb();
  await Partido.init(); // índice único de reservaId
}, DB_TIMEOUT);
afterAll(disconnectDb);

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  reservas.actualizar.mockImplementation(async (id, reserva) => reserva);
  reservas.quitarJugador.mockResolvedValue(undefined);
});
afterEach(async () => {
  jest.resetAllMocks();
  jest.restoreAllMocks();
  await Partido.deleteMany({});
});

describe('POST /partidos · abrir un partido desde una reserva', () => {
  const organizadorId = newId();
  const token = tokenJugador(organizadorId);

  test('201 + Location: abre la reserva y guarda el partido abierto', async () => {
    const reserva = reservaDe(organizadorId);
    reservas.obtener.mockResolvedValue(reserva);

    const res = await abrir(token, { reservaId: reserva.id, nivelObjetivo: 3.5 });

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`${API}/${res.body.id}`);
    expect(res.body).toMatchObject({
      reservaId: reserva.id,
      clubId: reserva.clubId,
      organizadorId,
      jugadores: [organizadorId],
      nivelObjetivo: 3.5,
      estado: 'abierto',
      resultado: [],
    });
    expect(res.body).not.toHaveProperty('jugadoresReserva');
    expect(reservas.actualizar).toHaveBeenCalledWith(
      reserva.id,
      { ...reserva, abierta: true },
      expect.objectContaining({ authorization: `Bearer ${token}` }),
    );
  });

  test('201 completo si la reserva ya trae 4 jugadores, en el mismo orden', async () => {
    const jugadores = [organizadorId, newId(), newId(), newId()];
    const reserva = reservaDe(organizadorId, { jugadores });
    reservas.obtener.mockResolvedValue(reserva);

    const res = await abrir(token, { reservaId: reserva.id });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ estado: 'completo', jugadores });
    expect(res.body).not.toHaveProperty('nivelObjetivo');
  });

  test('401 sin token', async () => {
    const res = await request(app).post(API).send({ reservaId: newId() });

    expect(res.status).toBe(401);
    expect(reservas.obtener).not.toHaveBeenCalled();
  });

  test('403 si quien lo abre es un admin_club', async () => {
    const res = await abrir(tokenAdmin(), { reservaId: newId() });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
    expect(reservas.obtener).not.toHaveBeenCalled();
  });

  test.each([
    ['falta reservaId', {}, 'reservaId'],
    ['reservaId no es un ObjectId', { reservaId: 'abc' }, 'reservaId'],
    ['nivelObjetivo por encima de 7', { reservaId: newId(), nivelObjetivo: 8 }, 'nivelObjetivo'],
    ['nivelObjetivo no es un número', { reservaId: newId(), nivelObjetivo: 'alto' }, 'nivelObjetivo'],
  ])('400 VALIDATION_ERROR si %s, sin llamar a Reservas', async (_caso, body, campo) => {
    const res = await abrir(token, body);

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', details: [expect.objectContaining({ field: campo })] });
    expect(reservas.obtener).not.toHaveBeenCalled();
  });

  test('409 CONFLICT si la reserva ya tiene partido, sin llamar a Reservas', async () => {
    const existente = await guardarPartido({ organizadorId });

    const res = await abrir(token, { reservaId: existente.reservaId.toString() });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CONFLICT');
    expect(reservas.obtener).not.toHaveBeenCalled();
  });

  test('403 FORBIDDEN si la reserva es de otro jugador', async () => {
    const reserva = reservaDe(newId());
    reservas.obtener.mockResolvedValue(reserva);

    const res = await abrir(token, { reservaId: reserva.id });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
    expect(reservas.actualizar).not.toHaveBeenCalled();
  });

  test.each([
    ['está cancelada', { estado: 'cancelada' }],
    ['ya ha empezado', { inicio: new Date(Date.now() - 60_000).toISOString() }],
  ])('409 INVALID_STATE si la reserva %s', async (_caso, cambios) => {
    const reserva = reservaDe(organizadorId, cambios);
    reservas.obtener.mockResolvedValue(reserva);

    const res = await abrir(token, { reservaId: reserva.id });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
    expect(reservas.actualizar).not.toHaveBeenCalled();
  });

  test('devuelve tal cual el 404 de Reservas', async () => {
    reservas.obtener.mockRejectedValue(new AppError(404, 'NOT_FOUND', 'La reserva no existe'));

    const res = await abrir(token, { reservaId: newId() });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });

  test('503 si Reservas no responde al abrir la reserva, y no se crea el partido', async () => {
    const reserva = reservaDe(organizadorId);
    reservas.obtener.mockResolvedValue(reserva);
    reservas.actualizar.mockRejectedValue(reservasCaido());

    const res = await abrir(token, { reservaId: reserva.id });

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('SERVICE_UNAVAILABLE');
    expect(await Partido.countDocuments()).toBe(0);
  });

  test('si falla el guardado, vuelve a cerrar la reserva', async () => {
    const reserva = reservaDe(organizadorId);
    reservas.obtener.mockResolvedValue(reserva);
    jest.spyOn(Partido.prototype, 'save').mockRejectedValueOnce(new Error('Mongo caído'));

    const res = await abrir(token, { reservaId: reserva.id });

    expect(res.status).toBe(500);
    expect(reservas.actualizar).toHaveBeenLastCalledWith(reserva.id, { ...reserva, abierta: false }, expect.any(Object));
  });

  test('doble clic: si otra petición guarda antes el partido, 409 y la reserva sigue abierta', async () => {
    const reserva = reservaDe(organizadorId);
    // Mientras se consulta Reservas, la otra petición guarda su partido con la misma reserva.
    reservas.obtener.mockImplementation(async () => {
      await guardarPartido({ reservaId: reserva.id, organizadorId });
      return reserva;
    });

    const res = await abrir(token, { reservaId: reserva.id });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CONFLICT');
    expect(reservas.actualizar).toHaveBeenCalledTimes(1);
    expect(reservas.actualizar).toHaveBeenCalledWith(reserva.id, { ...reserva, abierta: true }, expect.any(Object));
  });
});

describe('GET /partidos', () => {
  test('200 con la página pedida, del más nuevo al más antiguo, y el total en X-Total-Count', async () => {
    for (let i = 0; i < 3; i += 1) await guardarPartido();
    const todos = await Partido.find().sort({ creadoEn: -1, _id: -1 });

    const res = await listar(tokenJugador(), '?limit=2&offset=1');

    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('3');
    expect(res.body.map((p) => p.id)).toEqual([todos[1].id, todos[2].id]);
  });

  test('200 con un array vacío si no hay partidos', async () => {
    const res = await listar(tokenJugador());

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(res.headers['x-total-count']).toBe('0');
  });

  test.each(['?limit=0', '?limit=101', '?offset=-1', '?limit=diez'])('400 VALIDATION_ERROR con %s', async (query) => {
    const res = await listar(tokenJugador(), query);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  test('401 sin token', async () => {
    const res = await request(app).get(API);

    expect(res.status).toBe(401);
  });
});

describe('GET /partidos/{id}', () => {
  test('200 con el partido', async () => {
    const partido = await guardarPartido({ nivelObjetivo: 4 });

    const res = await listar(tokenJugador(), `/${partido.id}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: partido.id, nivelObjetivo: 4, estado: 'abierto' });
  });

  test('404 NOT_FOUND si no existe', async () => {
    const res = await listar(tokenJugador(), `/${newId()}`);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });

  test('400 INVALID_ID si el id no es un ObjectId', async () => {
    const res = await listar(tokenJugador(), '/abc');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_ID');
  });
});

describe('DELETE /partidos/{id}', () => {
  const organizadorId = newId();
  const amigo = newId(); // venía en la reserva: no se le quita
  const unido = newId(); // se unió al partido: se le quita de la reserva

  const partidoConUnido = () =>
    guardarPartido({ organizadorId, jugadores: [organizadorId, amigo, unido], jugadoresReserva: [organizadorId, amigo] });

  const reservaDelPartido = (partido, cambios) =>
    reservaDe(organizadorId, { id: partido.reservaId.toString(), jugadores: partido.jugadores.map(String), abierta: true, ...cambios });

  test('204: el organizador cierra la reserva, quita a quien se unió y borra el partido', async () => {
    const partido = await partidoConUnido();
    const reserva = reservaDelPartido(partido);
    reservas.obtener.mockResolvedValue(reserva);

    const res = await borrar(tokenJugador(organizadorId), partido.id);

    expect(res.status).toBe(204);
    expect(reservas.actualizar).toHaveBeenCalledWith(reserva.id, { ...reserva, abierta: false }, expect.any(Object));
    expect(reservas.quitarJugador).toHaveBeenCalledTimes(1);
    expect(reservas.quitarJugador).toHaveBeenCalledWith(reserva.id, unido, expect.any(Object));
    expect(reservas.borrar).not.toHaveBeenCalled();
    expect(await Partido.findById(partido.id)).toBeNull();
  });

  test('204 si lo borra el admin_club del club del partido', async () => {
    const partido = await partidoConUnido();
    reservas.obtener.mockResolvedValue(reservaDelPartido(partido));

    const res = await borrar(tokenAdmin(partido.clubId.toString()), partido.id);

    expect(res.status).toBe(204);
    expect(await Partido.findById(partido.id)).toBeNull();
  });

  test.each([
    ['otro jugador', () => tokenJugador()],
    ['el admin de otro club', () => tokenAdmin()],
  ])('403 FORBIDDEN si lo intenta %s, sin llamar a Reservas', async (_caso, token) => {
    const partido = await partidoConUnido();

    const res = await borrar(token(), partido.id);

    expect(res.status).toBe(403);
    expect(reservas.obtener).not.toHaveBeenCalled();
    expect(await Partido.findById(partido.id)).not.toBeNull();
  });

  test('409 INVALID_STATE si el partido ya se ha jugado, sin llamar a Reservas', async () => {
    const jugadores = [organizadorId, amigo, unido, newId()];
    const partido = await guardarPartido({
      organizadorId,
      jugadores,
      estado: 'jugado',
      resultado: [{ pareja1: 6, pareja2: 3 }, { pareja1: 6, pareja2: 4 }],
    });

    const res = await borrar(tokenJugador(organizadorId), partido.id);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
    expect(reservas.obtener).not.toHaveBeenCalled();
    expect(await Partido.findById(partido.id)).not.toBeNull();
  });

  test('204 si el partido está cancelado', async () => {
    const partido = await guardarPartido({ organizadorId, estado: 'cancelado' });
    reservas.obtener.mockResolvedValue(reservaDelPartido(partido, { estado: 'cancelada' }));
    reservas.actualizar.mockRejectedValue(new AppError(409, 'INVALID_STATE', 'La reserva está cancelada'));

    const res = await borrar(tokenJugador(organizadorId), partido.id);

    expect(res.status).toBe(204);
    expect(await Partido.findById(partido.id)).toBeNull();
  });

  test('404 NOT_FOUND si no existe', async () => {
    const res = await borrar(tokenJugador(), newId());

    expect(res.status).toBe(404);
  });

  test('204 sin quitar a nadie si la reserva ya está cancelada o ha empezado (409 INVALID_STATE)', async () => {
    const partido = await partidoConUnido();
    reservas.obtener.mockResolvedValue(reservaDelPartido(partido, { estado: 'cancelada' }));
    reservas.actualizar.mockRejectedValue(new AppError(409, 'INVALID_STATE', 'La reserva está cancelada'));

    const res = await borrar(tokenJugador(organizadorId), partido.id);

    expect(res.status).toBe(204);
    expect(reservas.quitarJugador).not.toHaveBeenCalled();
    expect(await Partido.findById(partido.id)).toBeNull();
  });

  test('204 si la reserva ya no existe', async () => {
    const partido = await partidoConUnido();
    reservas.obtener.mockRejectedValue(new AppError(404, 'NOT_FOUND', 'La reserva no existe'));

    const res = await borrar(tokenJugador(organizadorId), partido.id);

    expect(res.status).toBe(204);
    expect(reservas.actualizar).not.toHaveBeenCalled();
    expect(await Partido.findById(partido.id)).toBeNull();
  });

  test('503 si Reservas no responde, y el partido no se borra', async () => {
    const partido = await partidoConUnido();
    reservas.obtener.mockResolvedValue(reservaDelPartido(partido));
    reservas.quitarJugador.mockRejectedValue(reservasCaido());

    const res = await borrar(tokenJugador(organizadorId), partido.id);

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('SERVICE_UNAVAILABLE');
    expect(await Partido.findById(partido.id)).not.toBeNull();
  });
});
