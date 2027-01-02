const { MongoMemoryReplSet } = require('mongodb-memory-server');

jest.setTimeout(30000);

const CLUB = '6751000000000000000000c1';
const OTRO_CLUB = '6751000000000000000000c2';
const id = (n) => `67510000000000000000000${n}`;

let replSet;
let handler;
let db;
let repo;
let space;
let Jugador;
let Participacion;

/** Ana y Marta empatan a ELO; Ana juega en los dos clubes, Luis solo en el otro y Eva en ninguno de los dos. */
const JUGADORES = [
  { jugadorId: id(1), nombre: 'Ana López', ciudad: 'Málaga', nivel: 3.5, categoria: '3a', elo: 1600, partidosJugados: 9, victorias: 6 },
  { jugadorId: id(2), nombre: 'Marta Ruiz', ciudad: 'Sevilla', nivel: 3.6, categoria: '3a', elo: 1600, partidosJugados: 4, victorias: 3 },
  { jugadorId: id(3), nombre: 'Luis Gil', ciudad: 'Sevilla', nivel: 4.5, categoria: '2a', elo: 1700, partidosJugados: 5, victorias: 5 },
  { jugadorId: id(4), nombre: 'Pablo Sanz', ciudad: 'Sevilla', nivel: 2, categoria: '5a', elo: 1400, partidosJugados: 2, victorias: 0 },
  { jugadorId: id(5), nombre: 'Eva Mora', ciudad: 'Dos Hermanas', nivel: 6, categoria: '1a', elo: 1900, partidosJugados: 1, victorias: 1 },
];
const PARTICIPACIONES = [
  { clubId: CLUB, jugadorId: id(1), partidosJugados: 3, victorias: 1 },
  { clubId: CLUB, jugadorId: id(2), partidosJugados: 4, victorias: 3 },
  { clubId: CLUB, jugadorId: id(4), partidosJugados: 2, victorias: 0 },
  { clubId: OTRO_CLUB, jugadorId: id(1), partidosJugados: 6, victorias: 5 },
  { clubId: OTRO_CLUB, jugadorId: id(3), partidosJugados: 5, victorias: 5 },
];

const plan = (respuesta) => jest.spyOn(space, 'consultarFuncionalidad').mockResolvedValue(respuesta);
const PREMIUM = { contrato: true, incluida: true };

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.MONGO_URL = replSet.getUri('ranking');
  ({ handler } = require('../../src/handler'));
  db = require('../../src/db');
  repo = require('../../src/repositories/ranking');
  space = require('../../src/clients/space');
  Jugador = require('../../src/models/jugador');
  Participacion = require('../../src/models/participacion');
  await db.conectar();
  await Jugador.insertMany(JUGADORES);
  await Participacion.insertMany(PARTICIPACIONES);
});

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  await db.desconectar();
  await replSet.stop();
});

/** `GET /api/v1/ranking` como lo manda la Function URL. */
async function consultar(query = '', { method = 'GET', path = '/api/v1/ranking' } = {}) {
  const res = await handler({
    version: '2.0',
    rawPath: path,
    rawQueryString: query,
    headers: { 'x-request-id': 'req-1' },
    requestContext: { http: { method, path } },
  });
  return { status: res.statusCode, headers: res.headers, body: JSON.parse(res.body) };
}

const nombres = ({ body }) => body.map(({ nombre }) => nombre.split(' ')[0]);
const total = ({ headers }) => headers['x-total-count'];

describe('GET /ranking · general', () => {
  test('sin token ni x-api-key → 200, por ELO descendente y con el total', async () => {
    const res = await consultar();
    expect(res.status).toBe(200);
    expect(nombres(res)).toEqual(['Eva', 'Luis', 'Ana', 'Marta', 'Pablo']);
    expect(total(res)).toBe('5');
    expect(res.headers['x-request-id']).toBe('req-1');
  });

  test('cada fila tiene los campos del contrato y ninguno más', async () => {
    const res = await consultar();
    expect(res.body[1]).toEqual({
      posicion: 2,
      jugadorId: id(3),
      nombre: 'Luis Gil',
      ciudad: 'Sevilla',
      categoria: '2a',
      elo: 1700,
      partidosJugados: 5,
      victorias: 5,
    });
  });

  test('no consulta SPACE: funciona aunque esté caído', async () => {
    const consulta = jest.spyOn(space, 'consultarFuncionalidad').mockRejectedValue(new Error('caído'));
    expect((await consultar()).status).toBe(200);
    expect(consulta).not.toHaveBeenCalled();
  });

  test('la ruta con barra final también funciona', async () => {
    expect((await consultar('', { path: '/api/v1/ranking/' })).status).toBe(200);
  });

  test('POST /api/v1/ranking → 404', async () => {
    expect((await consultar('', { method: 'POST' })).status).toBe(404);
  });

  test('un partido registrado con POST /elo sale en el ranking', async () => {
    const jugador = (n, nombre) => ({ jugadorId: id(n), nombre, nivel: 3, elo: 1500, ciudad: 'Cádiz' });
    await require('../../src/services/elo').registrarPartido({
      partidoId: '6751000000000000000000f1',
      clubId: '6751000000000000000000c9',
      ganadora: 0,
      parejas: [[jugador(6, 'Uno'), jugador(7, 'Dos')], [jugador(8, 'Tres'), jugador(9, 'Cuatro')]],
    });
    try {
      const res = await consultar('ciudad=cadiz');
      expect(res.body.map(({ posicion, elo, victorias }) => [posicion, elo, victorias])).toEqual([[1, 1516, 1], [2, 1516, 1], [3, 1484, 0], [4, 1484, 0]]);
    } finally {
      await Jugador.deleteMany({ ciudad: 'Cádiz' });
    }
  });
});

describe('GET /ranking · filtros', () => {
  test('ciudad: solo los de esa ciudad, con las posiciones y el total de la lista filtrada', async () => {
    const res = await consultar('ciudad=Sevilla');
    expect(nombres(res)).toEqual(['Luis', 'Marta', 'Pablo']);
    expect(res.body.map(({ posicion }) => posicion)).toEqual([1, 2, 3]);
    expect(total(res)).toBe('3');
  });

  test.each(['M%C3%A1laga', 'malaga', 'MALAGA', '%20malaga%20'])('ciudad=%s encuentra Málaga (sin tildes ni mayúsculas)', async (ciudad) => {
    const res = await consultar(`ciudad=${ciudad}`);
    expect(nombres(res)).toEqual(['Ana']);
    expect(total(res)).toBe('1');
  });

  test('ciudad con espacios (dos+hermanas)', async () => {
    expect(nombres(await consultar('ciudad=dos+hermanas'))).toEqual(['Eva']);
  });

  test('ciudad es el nombre completo, no una parte ni una expresión regular', async () => {
    expect((await consultar('ciudad=Sev')).body).toEqual([]);
    expect((await consultar('ciudad=.*')).body).toEqual([]);
  });

  test.each([
    ['1a', ['Eva']],
    ['2a', ['Luis']],
    ['3a', ['Ana', 'Marta']],
    ['4a', []],
    ['5a', ['Pablo']],
  ])('categoria=%s', async (categoria, esperados) => {
    const res = await consultar(`categoria=${categoria}`);
    expect(nombres(res)).toEqual(esperados);
    expect(total(res)).toBe(String(esperados.length));
  });

  test('ciudad y categoria a la vez', async () => {
    expect(nombres(await consultar('ciudad=sevilla&categoria=3a'))).toEqual(['Marta']);
  });

  test('una ciudad sin jugadores → 200 con lista vacía y total 0', async () => {
    const res = await consultar('ciudad=Lugo');
    expect(res).toMatchObject({ status: 200, body: [] });
    expect(total(res)).toBe('0');
  });
});

describe('GET /ranking · paginación', () => {
  test('limit y offset: la posición sigue la del ranking y el total no cambia', async () => {
    const res = await consultar('limit=2&offset=1');
    expect(res.body.map(({ posicion, nombre }) => [posicion, nombre])).toEqual([[2, 'Luis Gil'], [3, 'Ana López']]);
    expect(total(res)).toBe('5');
  });

  test('a igual ELO el orden es siempre el mismo: las páginas no repiten ni saltan a nadie', async () => {
    const paginas = [];
    for (const offset of [0, 1, 2, 3, 4]) paginas.push(...nombres(await consultar(`limit=1&offset=${offset}`)));
    expect(paginas).toEqual(['Eva', 'Luis', 'Ana', 'Marta', 'Pablo']);
  });

  test('offset más allá del final → 200 con lista vacía y el total', async () => {
    const res = await consultar('offset=50');
    expect(res).toMatchObject({ status: 200, body: [] });
    expect(total(res)).toBe('5');
  });

  test('por defecto 20 y como mucho 100', async () => {
    const pagina = jest.spyOn(repo, 'paginaJugadores');
    await consultar();
    await consultar('limit=100');
    expect(pagina.mock.calls.map(([, opciones]) => opciones)).toEqual([{ limit: 20, offset: 0 }, { limit: 100, offset: 0 }]);
  });
});

describe('GET /ranking · parámetros no válidos → 400', () => {
  test.each([
    ['ciudad=', 'ciudad'],
    ['ciudad=%20%20', 'ciudad'],
    ['categoria=', 'categoria'],
    ['categoria=6a', 'categoria'],
    ['categoria=3', 'categoria'],
    ['club=', 'club'],
    ['club=abc', 'club'],
    ['limit=0', 'limit'],
    ['limit=101', 'limit'],
    ['limit=', 'limit'],
    ['limit=2.5', 'limit'],
    ['limit=diez', 'limit'],
    ['offset=-1', 'offset'],
    ['offset=99999999999999999999', 'offset'],
  ])('%s', async (query, field) => {
    const consulta = plan(PREMIUM);
    const res = await consultar(query);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', requestId: 'req-1' });
    expect(res.body.details.map((d) => d.field)).toEqual([field]);
    expect(consulta).not.toHaveBeenCalled();
  });

  test('varios a la vez → un detalle por cada uno', async () => {
    const res = await consultar('categoria=x&club=y&limit=z');
    expect(res.body.details.map((d) => d.field)).toEqual(['categoria', 'club', 'limit']);
  });
});

describe('GET /ranking?club=', () => {
  test('solo quien ha jugado allí, con sus partidos y victorias en el club y su ELO único', async () => {
    const consulta = plan(PREMIUM);
    const res = await consultar(`club=${CLUB}`);
    expect(res.status).toBe(200);
    expect(res.body.map(({ posicion, nombre, elo, partidosJugados, victorias }) => [posicion, nombre, elo, partidosJugados, victorias])).toEqual([
      [1, 'Ana López', 1600, 3, 1],
      [2, 'Marta Ruiz', 1600, 4, 3],
      [3, 'Pablo Sanz', 1400, 2, 0],
    ]);
    expect(total(res)).toBe('3');
    expect(consulta).toHaveBeenCalledWith(CLUB, 'rankingClub', 'req-1');
  });

  test('con ciudad, categoria y paginación', async () => {
    plan(PREMIUM);
    expect(nombres(await consultar(`club=${CLUB}&ciudad=sevilla`))).toEqual(['Marta', 'Pablo']);
    expect(nombres(await consultar(`club=${CLUB}&categoria=3a&ciudad=malaga`))).toEqual(['Ana']);
    const pagina = await consultar(`club=${CLUB}&limit=1&offset=1`);
    expect(pagina.body).toMatchObject([{ posicion: 2, nombre: 'Marta Ruiz', partidosJugados: 4 }]);
    expect(total(pagina)).toBe('3');
  });

  test('un club Premium sin partidos → 200 con lista vacía', async () => {
    plan(PREMIUM);
    const res = await consultar('club=6751000000000000000000c3');
    expect(res).toMatchObject({ status: 200, body: [] });
    expect(total(res)).toBe('0');
  });

  test('su plan no incluye rankingClub → 403 FEATURE_NOT_IN_PLAN, sin datos', async () => {
    plan({ contrato: true, incluida: false });
    const res = await consultar('club=6751000000000000000000c4');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: 'FEATURE_NOT_IN_PLAN', details: [{ field: 'club' }], requestId: 'req-1' });
    expect(res.headers).not.toHaveProperty('x-total-count');
  });

  test('un club que SPACE no conoce → 404 NOT_FOUND', async () => {
    plan({ contrato: false, incluida: false });
    const res = await consultar('club=6751000000000000000000c5');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });

  test('SPACE caído → 503 con dependency space', async () => {
    const { noDisponible } = require('../../src/errors');
    jest.spyOn(space, 'consultarFuncionalidad').mockRejectedValue(noDisponible('space', 'No se ha podido comprobar el plan'));
    const res = await consultar('club=6751000000000000000000c6');
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ error: 'SERVICE_UNAVAILABLE', details: [{ field: 'dependency', message: 'space' }] });
  });
});

test('Mongo caído → 503 con dependency mongo, sin el detalle interno', async () => {
  jest.spyOn(repo, 'paginaJugadores').mockRejectedValue(Object.assign(new Error('10.0.0.1:27017'), { name: 'MongoNetworkError' }));
  const res = await consultar();
  expect(res.status).toBe(503);
  expect(res.body.details).toEqual([{ field: 'dependency', message: 'mongo' }]);
  expect(JSON.stringify(res.body)).not.toContain('10.0.0.1');
});
