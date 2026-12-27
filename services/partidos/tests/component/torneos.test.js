const request = require('supertest');
const app = require('../../src/app');
const Torneo = require('../../src/models/torneo');
const Partido = require('../../src/models/partido');
const AppError = require('../../src/errors/AppError');
const reservas = require('../../src/clients/reservas');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { firmar, tokenJugador, tokenAdmin, newId } = require('../helpers/tokens');

// Reservas se mockea entero: aquí se prueba la lógica de Torneos, no el cliente HTTP (eso va en tests/unit).
jest.mock('../../src/clients/reservas');

const API = '/api/v1/torneos';
const HORA = 3_600_000;
const DIA = 24 * HORA;

/** Una hora en punto dentro de `dias` días, en UTC. */
const enPunto = (dias, hora = 10) => {
  const fecha = new Date(Date.now() + dias * DIA);
  fecha.setUTCHours(hora, 0, 0, 0);
  return fecha;
};

const partidoDelCuadro = (hora, cambios = {}) => ({
  pistaId: newId(),
  inicio: enPunto(3, hora).toISOString(),
  fin: enPunto(3, hora + 1).toISOString(),
  ...cambios,
});

/** Cuerpo de `POST /torneos` como lo manda el panel del club. */
const nuevoTorneo = (cambios = {}) => ({
  nombre: 'Torneo de Reyes',
  categoria: '3a',
  fechaInicio: enPunto(3, 0).toISOString(),
  fechaFin: enPunto(4, 0).toISOString(),
  plazas: 4,
  partidos: [partidoDelCuadro(10), partidoDelCuadro(11), partidoDelCuadro(12)],
  ...cambios,
});

const pareja = () => ({ jugador1: newId(), jugador2: newId() });

/** Torneo ya guardado, como lo dejaría la saga, sin pasar por la API. */
function guardarTorneo(clubId, cambios = {}) {
  return Torneo.create({
    ...nuevoTorneo(),
    clubId,
    partidos: [partidoDelCuadro(10, { reservaId: newId() }), partidoDelCuadro(11, { reservaId: newId() })],
    estado: 'confirmado',
    ...cambios,
  });
}

/** Partido de un torneo, como lo crearía la saga. */
function guardarPartidoDeTorneo(torneo, cambios = {}) {
  return Partido.create({
    reservaId: newId(),
    clubId: torneo.clubId,
    organizadorId: newId(),
    torneoId: torneo.id,
    jugadores: [],
    ...cambios,
  });
}

const conToken = (req, token) => (token ? req.set('Authorization', `Bearer ${token}`) : req);
const crear = (token, body) => conToken(request(app).post(API), token).send(body);
const listar = (token, query = '') => conToken(request(app).get(`${API}${query}`), token);
const obtener = (token, id) => conToken(request(app).get(`${API}/${id}`), token);
const reemplazar = (token, id, body) => conToken(request(app).put(`${API}/${id}`), token).send(body);
const borrar = (token, id) => conToken(request(app).delete(`${API}/${id}`), token);

const reservasCaido = () => new AppError(503, 'SERVICE_UNAVAILABLE', 'El servicio de reservas no está disponible');

beforeAll(connectDb, DB_TIMEOUT);
afterAll(disconnectDb);

beforeEach(() => {
  reservas.borrar.mockResolvedValue(undefined);
});
afterEach(async () => {
  jest.resetAllMocks();
  await Promise.all([Torneo.deleteMany({}), Partido.deleteMany({})]);
});

describe('POST /torneos · crear un torneo', () => {
  const clubId = newId();
  const token = tokenAdmin(clubId);

  test('201 + Location: lo guarda pendiente en el club del admin', async () => {
    const res = await crear(token, nuevoTorneo());

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`${API}/${res.body.id}`);
    expect(res.body).toMatchObject({ clubId, nombre: 'Torneo de Reyes', categoria: '3a', plazas: 4, estado: 'pendiente', inscritos: [] });
    expect(res.body.partidos).toHaveLength(3);
    expect(await Torneo.countDocuments()).toBe(1);
  });

  test('el estado, el club y las reservas no los decide el cliente', async () => {
    const otroClub = newId();
    const partidos = [partidoDelCuadro(10, { reservaId: newId() })];

    const res = await crear(token, nuevoTorneo({ estado: 'confirmado', clubId: otroClub, partidos }));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ clubId, estado: 'pendiente' });
    expect(res.body.partidos[0].reservaId).toBeNull();
  });

  test('admite ya las parejas inscritas', async () => {
    const inscritos = [pareja(), pareja()];

    const res = await crear(token, nuevoTorneo({ inscritos }));

    expect(res.status).toBe(201);
    expect(res.body.inscritos).toEqual(inscritos);
  });

  test('400 si un partido no es de horas completas, con el campo que falla', async () => {
    const partidos = [partidoDelCuadro(10, { inicio: enPunto(3, 10).toISOString().replace(':00:00', ':30:00') })];

    const res = await crear(token, nuevoTorneo({ partidos }));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.details).toContainEqual(expect.objectContaining({ field: 'partidos.0.fin' }));
    expect(await Torneo.countDocuments()).toBe(0);
  });

  test('400 si falta el cuerpo', async () => {
    const res = await crear(token);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
  });

  test('401 sin token', async () => {
    expect((await crear(undefined, nuevoTorneo())).status).toBe(401);
  });

  test('403 si lo intenta un jugador', async () => {
    const res = await crear(tokenJugador(), nuevoTorneo());

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
  });

  test('403 si el admin aún no tiene club', async () => {
    const sinClub = firmar({ sub: newId(), rol: 'admin_club', nombre: 'Admin nuevo' });

    const res = await crear(sinClub, nuevoTorneo());

    expect(res.status).toBe(403);
    expect(await Torneo.countDocuments()).toBe(0);
  });
});

describe('GET /torneos · listar y consultar', () => {
  const clubId = newId();

  test('200 con la página pedida y el total en X-Total-Count, del más nuevo al más antiguo', async () => {
    await guardarTorneo(clubId, { nombre: 'Primero' });
    await guardarTorneo(clubId, { nombre: 'Segundo' });
    await guardarTorneo(clubId, { nombre: 'Tercero' });

    const res = await listar(tokenJugador(), '?limit=2');

    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('3');
    expect(res.body.map((t) => t.nombre)).toEqual(['Tercero', 'Segundo']);
  });

  test('400 si la paginación no es válida', async () => {
    const res = await listar(tokenJugador(), '?limit=0');

    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual(expect.objectContaining({ field: 'limit' }));
  });

  test('401 sin token', async () => {
    expect((await listar()).status).toBe(401);
  });

  test('200 con un torneo concreto', async () => {
    const torneo = await guardarTorneo(clubId);

    const res = await obtener(tokenJugador(), torneo.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: torneo.id, clubId, estado: 'confirmado' });
  });

  test('404 si no existe', async () => {
    const res = await obtener(tokenJugador(), newId());

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });

  test('400 si el id no es un ObjectId', async () => {
    expect((await obtener(tokenJugador(), 'abc')).body.error).toBe('INVALID_ID');
  });
});

describe('PUT /torneos/{id} · reemplazar los datos del torneo', () => {
  const clubId = newId();
  const token = tokenAdmin(clubId);

  /** Representación completa que manda el cliente, a partir del torneo guardado. */
  const representacion = (torneo, cambios = {}) => ({ ...torneo.toJSON(), ...cambios });

  test('200: cambia nombre, categoría, plazas e inscritos', async () => {
    const torneo = await guardarTorneo(clubId);
    const inscritos = [pareja(), pareja(), pareja()];

    const res = await reemplazar(token, torneo.id, representacion(torneo, { nombre: 'Open de Reyes', categoria: '2a', plazas: 8, inscritos }));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ nombre: 'Open de Reyes', categoria: '2a', plazas: 8, inscritos });
    expect((await Torneo.findById(torneo.id)).inscritos).toHaveLength(3);
  });

  test('las fechas, los partidos y el estado no cambian con PUT', async () => {
    const torneo = await guardarTorneo(clubId);
    const antes = torneo.toJSON();

    const res = await reemplazar(
      token,
      torneo.id,
      representacion(torneo, { estado: 'rechazado', fechaFin: enPunto(9).toISOString(), partidos: [partidoDelCuadro(16)] }),
    );

    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('confirmado');
    expect(res.body.fechaFin).toBe(antes.fechaFin.toISOString());
    expect(res.body.partidos.map((p) => p.reservaId)).toEqual(antes.partidos.map((p) => String(p.reservaId)));
  });

  test('400 si hay más parejas que plazas, y el torneo no cambia', async () => {
    const torneo = await guardarTorneo(clubId, { plazas: 2 });

    const res = await reemplazar(token, torneo.id, representacion(torneo, { inscritos: [pareja(), pareja(), pareja()] }));

    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual({ field: 'inscritos', message: 'Hay más parejas inscritas que plazas' });
    expect((await Torneo.findById(torneo.id)).inscritos).toHaveLength(0);
  });

  test('400 si falta un campo: PUT reemplaza el torneo entero', async () => {
    const torneo = await guardarTorneo(clubId);
    const { nombre, ...sinNombre } = representacion(torneo);

    const res = await reemplazar(token, torneo.id, sinNombre);

    expect(nombre).toBeDefined();
    expect(res.status).toBe(400);
    expect(res.body.details).toContainEqual(expect.objectContaining({ field: 'nombre' }));
  });

  test('409 si el torneo está rechazado: ya no sale adelante, y no cambia', async () => {
    const torneo = await guardarTorneo(clubId, { estado: 'rechazado' });

    const res = await reemplazar(token, torneo.id, representacion(torneo, { nombre: 'Otro nombre' }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
    expect((await Torneo.findById(torneo.id)).nombre).toBe('Torneo de Reyes');
  });

  test('403 si el admin es de otro club', async () => {
    const torneo = await guardarTorneo(clubId);

    const res = await reemplazar(tokenAdmin(newId()), torneo.id, representacion(torneo, { nombre: 'Otro' }));

    expect(res.status).toBe(403);
    expect((await Torneo.findById(torneo.id)).nombre).toBe('Torneo de Reyes');
  });

  test('403 si lo intenta un jugador', async () => {
    const torneo = await guardarTorneo(clubId);

    expect((await reemplazar(tokenJugador(), torneo.id, representacion(torneo))).status).toBe(403);
  });

  test('404 si no existe', async () => {
    const torneo = await guardarTorneo(clubId);

    expect((await reemplazar(token, newId(), representacion(torneo))).status).toBe(404);
  });
});

describe('DELETE /torneos/{id} · borrar un torneo', () => {
  const clubId = newId();
  const token = tokenAdmin(clubId);

  test('204: libera sus reservas y borra sus partidos y el torneo', async () => {
    const torneo = await guardarTorneo(clubId);
    await guardarPartidoDeTorneo(torneo);
    const otroPartido = await guardarPartidoDeTorneo(await guardarTorneo(clubId));

    const res = await borrar(token, torneo.id);

    expect(res.status).toBe(204);
    const reservasBorradas = reservas.borrar.mock.calls.map(([reservaId]) => String(reservaId));
    expect(reservasBorradas).toEqual(torneo.partidos.map((p) => String(p.reservaId)));
    expect(reservas.borrar).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ authorization: `Bearer ${token}` }));
    expect(await Torneo.exists({ _id: torneo.id })).toBeNull();
    expect(await Partido.find().distinct('_id')).toEqual([otroPartido._id]);
  });

  test('un torneo rechazado no tiene reservas que liberar', async () => {
    const torneo = await guardarTorneo(clubId, { estado: 'rechazado', partidos: [partidoDelCuadro(10)] });

    const res = await borrar(token, torneo.id);

    expect(res.status).toBe(204);
    expect(reservas.borrar).not.toHaveBeenCalled();
  });

  test('409 si algún partido ya se ha jugado, sin llamar a Reservas', async () => {
    const torneo = await guardarTorneo(clubId);
    await guardarPartidoDeTorneo(torneo, {
      jugadores: [newId(), newId(), newId(), newId()],
      estado: 'jugado',
      resultado: [{ pareja1: 6, pareja2: 4 }, { pareja1: 6, pareja2: 3 }],
    });

    const res = await borrar(token, torneo.id);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
    expect(reservas.borrar).not.toHaveBeenCalled();
    expect(await Torneo.exists({ _id: torneo.id })).not.toBeNull();
  });

  test('503 si Reservas no responde, y el torneo no se borra', async () => {
    const torneo = await guardarTorneo(clubId);
    await guardarPartidoDeTorneo(torneo);
    reservas.borrar.mockRejectedValue(reservasCaido());

    const res = await borrar(token, torneo.id);

    expect(res.status).toBe(503);
    expect(await Torneo.exists({ _id: torneo.id })).not.toBeNull();
    expect(await Partido.countDocuments({ torneoId: torneo.id })).toBe(1);
  });

  test('403 si el admin es de otro club', async () => {
    const torneo = await guardarTorneo(clubId);

    const res = await borrar(tokenAdmin(newId()), torneo.id);

    expect(res.status).toBe(403);
    expect(reservas.borrar).not.toHaveBeenCalled();
  });

  test('403 si lo intenta un jugador', async () => {
    const torneo = await guardarTorneo(clubId);

    expect((await borrar(tokenJugador(), torneo.id)).status).toBe(403);
  });

  test('404 si no existe', async () => {
    expect((await borrar(token, newId())).status).toBe(404);
  });
});
