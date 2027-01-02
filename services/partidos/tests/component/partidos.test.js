const request = require('supertest');
const app = require('../../src/app');
const Partido = require('../../src/models/partido');
const AppError = require('../../src/errors/AppError');
const reservas = require('../../src/clients/reservas');
const space = require('../../src/clients/space');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { tokenJugador, tokenAdmin, newId } = require('../helpers/tokens');
const { reservaDe, guardarPartido, guardarPartidoSinFecha, reservasCaido, spaceCaido, clubSinContrato } = require('../helpers/partidos');

// Reservas y SPACE se mockean enteros: aquí se prueba la lógica de Partidos, no los clientes HTTP (eso va en tests/unit).
jest.mock('../../src/clients/reservas');
jest.mock('../../src/clients/space');

const API = '/api/v1/partidos';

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
  space.tieneFuncionalidad.mockResolvedValue(true);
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
      inicio: reserva.inicio,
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

describe('POST /partidos · matchmaking según el plan del club', () => {
  const organizadorId = newId();
  const token = tokenJugador(organizadorId);
  let reserva;

  beforeEach(() => {
    reserva = reservaDe(organizadorId);
    reservas.obtener.mockResolvedValue(reserva);
  });

  test('201 con nivel si el plan lo incluye: pregunta por el club de la reserva', async () => {
    const res = await abrir(token, { reservaId: reserva.id, nivelObjetivo: 3.5 });

    expect(res.status).toBe(201);
    expect(space.tieneFuncionalidad).toHaveBeenCalledTimes(1);
    expect(space.tieneFuncionalidad).toHaveBeenCalledWith(reserva.clubId, 'matchmaking', expect.any(Object));
  });

  test('403 FEATURE_NOT_IN_PLAN si el plan no lo incluye: ni abre la reserva ni crea el partido', async () => {
    space.tieneFuncionalidad.mockResolvedValue(false);

    const res = await abrir(token, { reservaId: reserva.id, nivelObjetivo: 3.5 });

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      error: 'FEATURE_NOT_IN_PLAN',
      details: [expect.objectContaining({ field: 'nivelObjetivo' })],
    });
    expect(reservas.actualizar).not.toHaveBeenCalled();
    expect(await Partido.countDocuments()).toBe(0);
  });

  test('503 si SPACE no responde: ni abre la reserva ni crea el partido', async () => {
    space.tieneFuncionalidad.mockRejectedValue(spaceCaido());

    const res = await abrir(token, { reservaId: reserva.id, nivelObjetivo: 3.5 });

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ error: 'SERVICE_UNAVAILABLE', details: [{ field: 'dependency', message: 'space' }] });
    expect(reservas.actualizar).not.toHaveBeenCalled();
    expect(await Partido.countDocuments()).toBe(0);
  });

  test('500 si el club no tiene contrato en SPACE', async () => {
    space.tieneFuncionalidad.mockRejectedValue(clubSinContrato());

    const res = await abrir(token, { reservaId: reserva.id, nivelObjetivo: 3.5 });

    expect(res.status).toBe(500);
    expect(res.body.error).toBe('INTERNAL_ERROR');
    expect(reservas.actualizar).not.toHaveBeenCalled();
  });

  test.each([
    ['sin nivelObjetivo', {}],
    ['con nivelObjetivo null', { nivelObjetivo: null }],
  ])('201 %s sin consultar SPACE, aunque esté caído', async (_caso, body) => {
    space.tieneFuncionalidad.mockRejectedValue(spaceCaido());

    const res = await abrir(token, { reservaId: reserva.id, ...body });

    expect(res.status).toBe(201);
    expect(space.tieneFuncionalidad).not.toHaveBeenCalled();
  });

  test('no se consulta SPACE por la reserva de otro jugador (403 FORBIDDEN)', async () => {
    reservas.obtener.mockResolvedValue(reservaDe(newId()));

    const res = await abrir(token, { reservaId: reserva.id, nivelObjetivo: 3.5 });

    expect(res.body.error).toBe('FORBIDDEN');
    expect(space.tieneFuncionalidad).not.toHaveBeenCalled();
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

describe('GET /partidos?abiertos=true&nivel= · matchmaking', () => {
  const token = tokenJugador();
  const ids = (res) => res.body.map((p) => p.id).sort();
  const deTodos = (...partidos) => partidos.map((p) => p.id).sort();
  /** SPACE solo da matchmaking a estos clubes. */
  const conPlan = (...clubes) => space.tieneFuncionalidad.mockImplementation(async (clubId) => clubes.includes(clubId));

  test('?abiertos=true: solo los abiertos, de cualquier club y sin consultar SPACE', async () => {
    const conNivel = await guardarPartido({ nivelObjetivo: 3.5 });
    const sinNivel = await guardarPartido();
    await guardarPartido({ estado: 'cancelado' });
    await guardarPartido({ jugadores: [newId(), newId(), newId(), newId()], estado: 'completo' });

    const res = await listar(token, '?abiertos=true');

    expect(res.status).toBe(200);
    expect(ids(res)).toEqual(deTodos(conNivel, sinNivel));
    expect(res.headers['x-total-count']).toBe('2');
    expect(space.tieneFuncionalidad).not.toHaveBeenCalled();
  });

  test('los partidos de torneo no salen: nadie se puede unir a ellos', async () => {
    await guardarPartido({ torneoId: newId(), jugadores: [], nivelObjetivo: 3.5 });

    expect((await listar(token, '?abiertos=true')).body).toEqual([]);
    expect((await listar(token, '?abiertos=true&nivel=3.5')).body).toEqual([]);
    expect((await listar(token)).body).toHaveLength(1);
  });

  test('con nivel: a 0,5 o menos, con los extremos incluidos, y sin los que no piden nivel', async () => {
    const clubId = newId();
    const encajan = [];
    for (const nivelObjetivo of [3, 3.5, 4]) encajan.push(await guardarPartido({ clubId, nivelObjetivo }));
    for (const nivelObjetivo of [2.9, 4.1, undefined]) await guardarPartido({ clubId, nivelObjetivo });

    const res = await listar(token, '?abiertos=true&nivel=3.5');

    expect(res.status).toBe(200);
    expect(ids(res)).toEqual(deTodos(...encajan));
    expect(res.headers['x-total-count']).toBe('3');
  });

  test('con nivel: no salen los de clubes sin matchmaking, y el total y las páginas cuadran', async () => {
    const [pro, premium, basico] = [newId(), newId(), newId()];
    conPlan(pro, premium);
    const visibles = [];
    for (const clubId of [pro, basico, premium, basico, pro]) {
      const partido = await guardarPartido({ clubId, nivelObjetivo: 3.5 });
      if (clubId !== basico) visibles.push(partido);
    }

    const pagina1 = await listar(token, '?abiertos=true&nivel=3.5&limit=2');
    const pagina2 = await listar(token, '?abiertos=true&nivel=3.5&limit=2&offset=2');

    expect(pagina1.body).toHaveLength(2);
    expect(pagina2.body).toHaveLength(1);
    expect(pagina1.headers['x-total-count']).toBe('3');
    expect([...ids(pagina1), ...ids(pagina2)].sort()).toEqual(deTodos(...visibles));
    expect((await listar(token, '?abiertos=true')).headers['x-total-count']).toBe('5');
  });

  test('una consulta a SPACE por club, no por partido, y ninguna más al repetir', async () => {
    const [a, b, lejos] = [newId(), newId(), newId()];
    for (const clubId of [a, a, a, b, b]) await guardarPartido({ clubId, nivelObjetivo: 3.5 });
    await guardarPartido({ clubId: lejos, nivelObjetivo: 6 }); // No encaja: no hace falta su plan.

    await listar(token, '?abiertos=true&nivel=3.5');
    await listar(token, '?abiertos=true&nivel=3.5');

    expect(space.tieneFuncionalidad.mock.calls.map(([clubId]) => clubId).sort()).toEqual([a, b].sort());
  });

  test('200 vacío si ningún club tiene matchmaking: el listado nunca da 403', async () => {
    conPlan();
    await guardarPartido({ nivelObjetivo: 3.5 });

    const res = await listar(token, '?abiertos=true&nivel=3.5');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(res.headers['x-total-count']).toBe('0');
  });

  test('un club sin contrato en SPACE no estropea la lista de los demás', async () => {
    const [bueno, borrado] = [newId(), newId()];
    space.tieneFuncionalidad.mockImplementation(async (clubId) => {
      if (clubId === borrado) throw clubSinContrato();
      return true;
    });
    const visible = await guardarPartido({ clubId: bueno, nivelObjetivo: 3.5 });
    await guardarPartido({ clubId: borrado, nivelObjetivo: 3.5 });

    const res = await listar(token, '?abiertos=true&nivel=3.5');

    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([visible.id]);
  });

  test('503 con nivel si SPACE no responde; sin nivel, la lista funciona', async () => {
    space.tieneFuncionalidad.mockRejectedValue(spaceCaido());
    await guardarPartido({ nivelObjetivo: 3.5 });

    const res = await listar(token, '?abiertos=true&nivel=3.5');

    expect(res.status).toBe(503);
    expect(res.body.details).toEqual([{ field: 'dependency', message: 'space' }]);
    expect((await listar(token, '?abiertos=true')).body).toHaveLength(1);
  });

  test.each([
    ['?abiertos=true&nivel=0.9', 'nivel'],
    ['?abiertos=true&nivel=7.1', 'nivel'],
    ['?abiertos=true&nivel=alto', 'nivel'],
    ['?abiertos=true&nivel=', 'nivel'],
    ['?abiertos=true&nivel=3&nivel=4', 'nivel'],
    ['?nivel=3.5', 'nivel'],
    ['?abiertos=si', 'abiertos'],
    ['?abiertos=false', 'abiertos'],
  ])('400 VALIDATION_ERROR con %s', async (query, campo) => {
    const res = await listar(token, query);

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', details: [expect.objectContaining({ field: campo })] });
    expect(space.tieneFuncionalidad).not.toHaveBeenCalled();
  });
});

describe('GET /partidos?abiertos=true · partidos cuya hora ya ha pasado', () => {
  const token = tokenJugador();
  const TEMPORIZADORES = [
    'hrtime', 'nextTick', 'performance', 'queueMicrotask',
    'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout',
  ];
  afterEach(() => jest.useRealTimers());

  const enMinutos = (minutos) => new Date(Date.now() + minutos * 60_000);

  test.each(['?abiertos=true', '?abiertos=true&nivel=3.5'])('%s: solo los que no han empezado, también en el total', async (query) => {
    const proximo = await guardarPartido({ nivelObjetivo: 3.5, inicio: enMinutos(1) });
    await guardarPartido({ nivelObjetivo: 3.5, inicio: enMinutos(-1) });
    await guardarPartido({ nivelObjetivo: 3.5, inicio: enMinutos(-3 * 24 * 60) });

    const res = await listar(token, query);

    expect(res.status).toBe(200);
    expect(res.body.map((p) => p.id)).toEqual([proximo.id]);
    expect(res.headers['x-total-count']).toBe('1');
  });

  test('uno que empieza justo ahora ya no sale: Reservas tampoco deja unirse', async () => {
    const ahora = enMinutos(0);
    await guardarPartido({ inicio: ahora });
    // Solo se congela la fecha: Mongo y Express necesitan los temporizadores de verdad.
    jest.useFakeTimers({ now: ahora, doNotFake: TEMPORIZADORES });

    const res = await listar(token, '?abiertos=true');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  test.each(['?abiertos=true', '?abiertos=true&nivel=3.5'])('%s: los guardados sin fecha no salen', async (query) => {
    await guardarPartidoSinFecha({ nivelObjetivo: 3.5 });

    const res = await listar(token, query);

    expect(res.body).toEqual([]);
    expect(res.headers['x-total-count']).toBe('0');
  });

  test('sin el filtro siguen saliendo todos, con su inicio si lo tienen', async () => {
    const pasado = await guardarPartido({ inicio: enMinutos(-1) });
    const sinFecha = await guardarPartidoSinFecha();

    const res = await listar(token);

    expect(res.headers['x-total-count']).toBe('2');
    expect(res.body.find((p) => p.id === pasado.id).inicio).toBe(pasado.inicio.toISOString());
    expect(res.body.find((p) => p.id === sinFecha.id)).not.toHaveProperty('inicio');
  });

  test('no se consulta SPACE por un club que solo tiene partidos pasados', async () => {
    await guardarPartido({ nivelObjetivo: 3.5, inicio: enMinutos(-1) });

    await listar(token, '?abiertos=true&nivel=3.5');

    expect(space.tieneFuncionalidad).not.toHaveBeenCalled();
  });
});

describe('GET /partidos?jugador= · los partidos de un jugador', () => {
  const jugadorId = newId();
  const token = tokenJugador(jugadorId);
  const ids = (res) => res.body.map((p) => p.id).sort();
  const deTodos = (...partidos) => partidos.map((p) => p.id).sort();

  test('200 con los que organiza y a los que se ha unido, en cualquier estado, y sin consultar SPACE', async () => {
    const organizado = await guardarPartido({ organizadorId: jugadorId });
    const unido = await guardarPartido({ jugadores: [newId(), jugadorId] });
    const completo = await guardarPartido({ jugadores: [newId(), newId(), newId(), jugadorId], estado: 'completo' });
    const cancelado = await guardarPartido({ organizadorId: jugadorId, estado: 'cancelado' });
    const deTorneo = await guardarPartido({ torneoId: newId(), jugadores: [jugadorId] });
    await guardarPartido();

    const res = await listar(token, `?jugador=${jugadorId}`);

    expect(res.status).toBe(200);
    expect(ids(res)).toEqual(deTodos(organizado, unido, completo, cancelado, deTorneo));
    expect(res.headers['x-total-count']).toBe('5');
    expect(space.tieneFuncionalidad).not.toHaveBeenCalled();
  });

  test('200 vacío si no juega ninguno', async () => {
    await guardarPartido();

    const res = await listar(token, `?jugador=${jugadorId}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(res.headers['x-total-count']).toBe('0');
  });

  test('se combina con ?abiertos=true&nivel= y con la paginación', async () => {
    const abierto = await guardarPartido({ organizadorId: jugadorId, nivelObjetivo: 3.5 });
    await guardarPartido({ organizadorId: jugadorId, nivelObjetivo: 6 });
    await guardarPartido({ organizadorId: jugadorId, nivelObjetivo: 3.5, estado: 'cancelado' });
    await guardarPartido({ nivelObjetivo: 3.5 });

    const filtrado = await listar(token, `?jugador=${jugadorId}&abiertos=true&nivel=3.5`);
    const pagina = await listar(token, `?jugador=${jugadorId}&limit=1`);

    expect(ids(filtrado)).toEqual([abierto.id]);
    expect(pagina.body).toHaveLength(1);
    expect(pagina.headers['x-total-count']).toBe('3');
  });

  test.each([
    ['no es un id', '?jugador=pepe'],
    ['está vacío', '?jugador='],
    ['viene repetido', `?jugador=${newId()}&jugador=${newId()}`],
  ])('400 VALIDATION_ERROR si %s', async (_caso, query) => {
    const res = await listar(token, query);

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', details: [{ field: 'jugador' }] });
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
