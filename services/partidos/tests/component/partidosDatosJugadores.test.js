const request = require('supertest');
const app = require('../../src/app');
const Partido = require('../../src/models/partido');
const JugadorMV = require('../../src/models/jugadorMV');
const reservas = require('../../src/clients/reservas');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { tokenJugador, newId } = require('../helpers/tokens');
const { reservaDe, guardarPartido } = require('../helpers/partidos');

jest.mock('../../src/clients/reservas');
jest.mock('../../src/clients/space');

const API = '/api/v1/partidos';
const [ana, luis, eva, sinFicha, borrado] = Array.from({ length: 5 }, newId);
const ANA = { jugadorId: ana, nombre: 'Ana Ruiz', nivel: 3.5 };
const LUIS = { jugadorId: luis, nombre: 'Luis Gil', nivel: 4 };
const EVA = { jugadorId: eva, nombre: 'Eva Sanz', nivel: 2.5 };
const sinDatos = (jugadorId) => ({ jugadorId, nombre: null, nivel: null });

const token = tokenJugador(ana);
const pedir = (method, path = '', quien = token) => request(app)[method](`${API}${path}`).set('Authorization', `Bearer ${quien}`);

beforeAll(async () => {
  await connectDb();
  await Promise.all([Partido.init(), JugadorMV.init()]);
}, DB_TIMEOUT);
afterAll(disconnectDb);

beforeEach(async () => {
  await JugadorMV.create([...[ANA, LUIS, EVA].map((datos) => ({ ...datos, elo: 1500, ciudad: 'Sevilla' })), { jugadorId: borrado, eliminado: true }]);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await Promise.all([Partido.deleteMany({}), JugadorMV.deleteMany({})]);
});

describe('datosJugadores · GET /partidos', () => {
  test('cada partido trae el nombre y el nivel de los suyos, y `jugadores` sigue siendo la lista de ids', async () => {
    await guardarPartido({ organizadorId: ana, jugadores: [ana, luis] });
    await guardarPartido({ organizadorId: eva, jugadores: [eva, ana] });

    const res = await pedir('get');

    expect(res.status).toBe(200);
    expect(res.body.map((p) => p.jugadores)).toEqual([[eva, ana], [ana, luis]]);
    expect(res.body.map((p) => p.datosJugadores)).toEqual([[EVA, ANA], [ANA, LUIS]]);
  });

  test('una sola consulta a JugadorMV por página, sin ids repetidos', async () => {
    for (let i = 0; i < 3; i += 1) await guardarPartido({ organizadorId: ana, jugadores: [ana, luis] });
    const find = jest.spyOn(JugadorMV, 'find');

    await pedir('get');

    expect(find).toHaveBeenCalledTimes(1);
    expect(find.mock.calls[0][0].jugadorId.$in).toEqual([ana, luis]);
  });

  test('con la página vacía no se consulta JugadorMV', async () => {
    const find = jest.spyOn(JugadorMV, 'find');

    const res = await pedir('get');

    expect(res.body).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });
});

describe('datosJugadores · GET /partidos/{id}', () => {
  test('van en el orden de `jugadores`, que es el que define las parejas', async () => {
    const { id } = await guardarPartido({ organizadorId: ana, jugadores: [luis, eva, ana] });

    const res = await pedir('get', `/${id}`);

    expect(res.status).toBe(200);
    expect(res.body.datosJugadores).toEqual([LUIS, EVA, ANA]);
  });

  test('quien no está en JugadorMV o ha borrado su cuenta sale con null, sin perder su sitio', async () => {
    const { id } = await guardarPartido({ organizadorId: ana, jugadores: [sinFicha, ana, borrado] });

    const res = await pedir('get', `/${id}`);

    expect(res.status).toBe(200);
    expect(res.body.datosJugadores).toEqual([sinDatos(sinFicha), ANA, sinDatos(borrado)]);
  });

  test('no enseña más datos de la ficha que el nombre y el nivel', async () => {
    const { id } = await guardarPartido({ organizadorId: ana });

    const res = await pedir('get', `/${id}`);

    expect(Object.keys(res.body.datosJugadores[0])).toEqual(['jugadorId', 'nombre', 'nivel']);
  });

  test('un partido de torneo sin jugadores trae la lista vacía', async () => {
    const { id } = await guardarPartido({ torneoId: newId(), jugadores: [], jugadoresReserva: [] });

    const res = await pedir('get', `/${id}`);

    expect(res.body.datosJugadores).toEqual([]);
  });
});

describe('datosJugadores · al escribir', () => {
  test('POST /partidos los devuelve', async () => {
    const reserva = reservaDe(ana, { jugadores: [ana, luis] });
    reservas.obtener.mockResolvedValue(reserva);

    const res = await pedir('post').send({ reservaId: reserva.id });

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`${API}/${res.body.id}`);
    expect(res.body.datosJugadores).toEqual([ANA, LUIS]);
  });

  test('POST /partidos/{id}/jugadores devuelve también los del que se une', async () => {
    const { id } = await guardarPartido({ organizadorId: ana });

    const res = await pedir('post', `/${id}/jugadores`, tokenJugador(luis));

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`${API}/${id}/jugadores/${luis}`);
    expect(res.body.datosJugadores).toEqual([ANA, LUIS]);
  });

  test('el PUT ignora los que le manden, y repetir lo que dio el GET no cambia nada', async () => {
    const { id } = await guardarPartido({ organizadorId: ana });
    const { body: leido } = await pedir('get', `/${id}`);

    const igual = await pedir('put', `/${id}`).send(leido);
    const falso = await pedir('put', `/${id}`).send({ ...leido, datosJugadores: [{ ...ANA, nombre: 'Otra', nivel: 7 }] });

    expect(igual.status).toBe(200);
    expect(igual.body).toEqual(leido);
    expect(falso.status).toBe(200);
    expect(falso.body).toEqual(leido);
    expect((await Partido.findById(id).lean())).not.toHaveProperty('datosJugadores');
  });
});
