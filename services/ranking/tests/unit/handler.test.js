const { MongoMemoryReplSet } = require('mongodb-memory-server');
const mongoose = require('mongoose');

jest.setTimeout(30000);

const API_KEY = 'test-ranking-key';
const PARTIDO = '6751000000000000000000a1';
const CLUB = '6751000000000000000000c1';
const OTRO_CLUB = '6751000000000000000000c2';
const IDS = ['6751000000000000000000aa', '6751000000000000000000bb', '6751000000000000000000cc', '6751000000000000000000dd'];

let replSet;
let handler;
let db;
let repo;
let Jugador;
let Participacion;
let PartidoProcesado;

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  process.env.MONGO_URL = replSet.getUri('ranking');
  ({ handler } = require('../../src/handler'));
  db = require('../../src/db');
  repo = require('../../src/repositories/ranking');
  Jugador = require('../../src/models/jugador');
  Participacion = require('../../src/models/participacion');
  PartidoProcesado = require('../../src/models/partidoProcesado');
  await db.conectar();
});

afterEach(async () => {
  jest.restoreAllMocks();
  await Promise.all([Jugador, Participacion, PartidoProcesado].map((model) => model.deleteMany({})));
});

afterAll(async () => {
  await db.desconectar();
  await replSet.stop();
});

/** El ejemplo de comunicacion.md §7.4. */
const cuerpo = (cambios = {}) => ({
  partidoId: PARTIDO,
  clubId: CLUB,
  parejas: [
    [
      { jugadorId: IDS[0], nombre: 'Ana López', nivel: 3.5, elo: 1510, ciudad: 'Sevilla' },
      { jugadorId: IDS[1], nombre: 'Luis Gil', nivel: 3.0, elo: 1480, ciudad: 'Sevilla' },
    ],
    [
      { jugadorId: IDS[2], nombre: 'Marta Ruiz', nivel: 3.5, elo: 1525, ciudad: 'Sevilla' },
      { jugadorId: IDS[3], nombre: 'Pablo Sanz', nivel: 3.0, elo: 1460, ciudad: 'Dos Hermanas' },
    ],
  ],
  ganadora: 0,
  ...cambios,
});

/** Evento de Function URL (payload 2.0) como el que manda AWS. */
const evento = ({ method = 'POST', path = '/elo', body = cuerpo(), headers = { 'x-api-key': API_KEY }, base64 = false } = {}) => {
  const texto = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    version: '2.0',
    rawPath: path,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req-1', ...headers },
    body: base64 ? Buffer.from(texto).toString('base64') : texto,
    isBase64Encoded: base64,
    requestContext: { http: { method, path }, requestId: 'aws-req' },
  };
};

async function llamar(opciones) {
  const res = await handler(evento(opciones));
  return { status: res.statusCode, headers: res.headers, body: JSON.parse(res.body) };
}

const elosDe = (body) => body.elos.map(({ elo }) => elo);
const jugador = (id) => Jugador.findOne({ jugadorId: id }).lean();
const nadaGuardado = async () => {
  const total = await Promise.all([Jugador, Participacion, PartidoProcesado].map((model) => model.countDocuments()));
  expect(total).toEqual([0, 0, 0]);
};

describe('POST /elo · x-api-key', () => {
  test('sin x-api-key → 401 UNAUTHORIZED y no guarda nada', async () => {
    const res = await llamar({ headers: {} });
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'UNAUTHORIZED', requestId: 'req-1' });
    await nadaGuardado();
  });

  test('x-api-key incorrecta → 401 UNAUTHORIZED, también antes de mirar el cuerpo', async () => {
    const res = await llamar({ headers: { 'x-api-key': 'otra-clave' }, body: '{roto' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
    await nadaGuardado();
  });

  test('la cabecera se reconoce aunque llegue con mayúsculas', async () => {
    const res = await llamar({ headers: { 'X-Api-Key': API_KEY } });
    expect(res.status).toBe(200);
  });
});

describe('POST /elo · cuerpo inválido → 400', () => {
  test('JSON mal formado → 400 VALIDATION_ERROR en body', async () => {
    const res = await llamar({ body: '{"partidoId":' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', details: [{ field: 'body' }] });
  });

  test('cuerpo vacío → 400', async () => {
    const res = await llamar({ body: '' });
    expect(res.status).toBe(400);
  });

  const jugadorCon = (cambios) => {
    const body = cuerpo();
    Object.assign(body.parejas[1][0], cambios);
    return body;
  };

  test.each([
    ['falta partidoId', cuerpo({ partidoId: undefined }), 'partidoId'],
    ['partidoId no es ObjectId', cuerpo({ partidoId: 'abc' }), 'partidoId'],
    ['clubId no es ObjectId', cuerpo({ clubId: 42 }), 'clubId'],
    ['ganadora 2', cuerpo({ ganadora: 2 }), 'ganadora'],
    ['ganadora en texto', cuerpo({ ganadora: '0' }), 'ganadora'],
    ['3 parejas', cuerpo({ parejas: [...cuerpo().parejas, cuerpo().parejas[0]] }), 'parejas'],
    ['una pareja de 1', cuerpo({ parejas: [cuerpo().parejas[0], [cuerpo().parejas[1][0]]] }), 'parejas'],
    ['jugador repetido', jugadorCon({ jugadorId: IDS[0] }), 'parejas'],
    ['nivel 8', jugadorCon({ nivel: 8 }), 'parejas[1][0].nivel'],
    ['sin nombre', jugadorCon({ nombre: '  ' }), 'parejas[1][0].nombre'],
    ['sin ciudad', jugadorCon({ ciudad: undefined }), 'parejas[1][0].ciudad'],
    ['elo negativo', jugadorCon({ elo: -1 }), 'parejas[1][0].elo'],
    ['jugadorId no es ObjectId', jugadorCon({ jugadorId: 'x' }), 'parejas[1][0].jugadorId'],
  ])('%s → 400 con field %s', async (_caso, body, field) => {
    const res = await llamar({ body });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.details.map((d) => d.field)).toContain(field);
    await nadaGuardado();
  });

  test('un array en vez de un objeto → 400', async () => {
    const res = await llamar({ body: [cuerpo()] });
    expect(res.status).toBe(400);
  });
});

describe('POST /elo · cálculo y guardado', () => {
  test('200 con los ELO del contrato y calculadoEn', async () => {
    const res = await llamar();
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/json');
    expect(res.body).toEqual({
      partidoId: PARTIDO,
      calculadoEn: expect.any(String),
      elos: [
        { jugadorId: IDS[0], elo: 1526 },
        { jugadorId: IDS[1], elo: 1496 },
        { jugadorId: IDS[2], elo: 1509 },
        { jugadorId: IDS[3], elo: 1444 },
      ],
    });
    expect(new Date(res.body.calculadoEn).toISOString()).toBe(res.body.calculadoEn);
  });

  test('guarda los jugadores con categoría, partidos y victorias', async () => {
    await llamar();
    expect(await jugador(IDS[0])).toMatchObject({ nombre: 'Ana López', ciudad: 'Sevilla', nivel: 3.5, categoria: '3a', elo: 1526, partidosJugados: 1, victorias: 1 });
    expect(await jugador(IDS[3])).toMatchObject({ ciudad: 'Dos Hermanas', categoria: '4a', elo: 1444, partidosJugados: 1, victorias: 0 });
    expect((await jugador(IDS[0])).actualizadoEn).toBeInstanceOf(Date);
  });

  test('guarda la participación de cada jugador en el club', async () => {
    await llamar();
    const participaciones = await Participacion.find({ clubId: CLUB }).lean();
    expect(participaciones).toHaveLength(4);
    const ana = participaciones.find((p) => String(p.jugadorId) === IDS[0]);
    expect(ana).toMatchObject({ partidosJugados: 1, victorias: 1 });
  });

  test('un jugador sin elo en la petición ni en la base empieza en 1500', async () => {
    const body = cuerpo();
    body.parejas.flat().forEach((j) => delete j.elo);
    const res = await llamar({ body });
    expect(elosDe(res.body)).toEqual([1516, 1516, 1484, 1484]);
  });

  test('el cuerpo puede llegar en base64 (Function URL)', async () => {
    const res = await llamar({ base64: true });
    expect(res.status).toBe(200);
    expect(elosDe(res.body)).toEqual([1526, 1496, 1509, 1444]);
  });
});

describe('POST /elo · idempotencia', () => {
  test('repetir el mismo partido devuelve lo mismo (mismo calculadoEn) y no suma dos veces', async () => {
    const primera = await llamar();
    const segunda = await llamar();
    expect(segunda.status).toBe(200);
    expect(segunda.body).toEqual(primera.body);
    expect(await jugador(IDS[0])).toMatchObject({ elo: 1526, partidosJugados: 1, victorias: 1 });
    expect(await Participacion.findOne({ jugadorId: IDS[0] }).lean()).toMatchObject({ partidosJugados: 1 });
  });

  test('un repetido con otro resultado devuelve el guardado, sin recalcular', async () => {
    const primera = await llamar();
    const otra = await llamar({ body: cuerpo({ ganadora: 1 }) });
    expect(otra.body).toEqual(primera.body);
    expect(await jugador(IDS[2])).toMatchObject({ victorias: 0, partidosJugados: 1 });
  });

  test('dos llamadas a la vez con el mismo partidoId → las dos 200 iguales y se cuenta una vez', async () => {
    const [a, b] = await Promise.all([llamar(), llamar()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toEqual(b.body);
    expect(await PartidoProcesado.countDocuments()).toBe(1);
    expect(await jugador(IDS[0])).toMatchObject({ elo: 1526, partidosJugados: 1 });
  });
});

describe('POST /elo · varios partidos', () => {
  test('el segundo partido parte del ELO guardado, no del que manda Partidos', async () => {
    await llamar();
    // Partidos manda ELOs atrasados (su JugadorMV aún no ha recibido elo.actualizado).
    const res = await llamar({ body: cuerpo({ partidoId: '6751000000000000000000a2', clubId: OTRO_CLUB }) });
    // De 1526/1496 contra 1509/1444 (medias 1511 y 1476,5): delta 14.
    expect(elosDe(res.body)).toEqual([1540, 1510, 1495, 1430]);
    expect(await jugador(IDS[0])).toMatchObject({ partidosJugados: 2, victorias: 2 });
  });

  test('cada club lleva su propia participación', async () => {
    await llamar();
    await llamar({ body: cuerpo({ partidoId: '6751000000000000000000a2', clubId: OTRO_CLUB, ganadora: 1 }) });
    const ana = await Participacion.find({ jugadorId: IDS[0] }).sort({ clubId: 1 }).lean();
    expect(ana.map(({ partidosJugados, victorias }) => [partidosJugados, victorias])).toEqual([[1, 1], [1, 0]]);
  });

  test('dos partidos distintos a la vez con los mismos jugadores no se pisan el ELO', async () => {
    const otro = cuerpo({ partidoId: '6751000000000000000000a2' });
    await Promise.all([llamar({ body: cuerpo() }), llamar({ body: otro })]);
    const ana = await jugador(IDS[0]);
    expect(ana.partidosJugados).toBe(2);
    // Si una transacción hubiera pisado a la otra, Ana se quedaría en 1526 (un solo partido sumado).
    expect(ana.elo).toBe(1540);
  });
});

describe('Rutas y errores', () => {
  test('GET /elo → 404 NOT_FOUND', async () => {
    const res = await llamar({ method: 'GET' });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });

  test('ruta desconocida → 404', async () => {
    const res = await llamar({ path: '/otra' });
    expect(res.status).toBe(404);
  });

  test('POST /elo/ con barra final también funciona', async () => {
    const res = await llamar({ path: '/elo/' });
    expect(res.status).toBe(200);
  });

  test('Mongo caído → 503 SERVICE_UNAVAILABLE con dependency mongo', async () => {
    const caido = Object.assign(new Error('connect ECONNREFUSED'), { name: 'MongoServerSelectionError' });
    jest.spyOn(repo, 'buscarProcesado').mockRejectedValue(caido);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = await llamar();
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ error: 'SERVICE_UNAVAILABLE', details: [{ field: 'dependency', message: 'mongo' }] });
  });

  test('error no previsto → 500 sin detalles internos', async () => {
    jest.spyOn(repo, 'buscarProcesado').mockRejectedValue(new Error('secreto interno'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = await llamar();
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'INTERNAL_ERROR', message: 'Error interno del servidor', requestId: 'req-1' });
  });

  test('GET /health → 200 con Mongo ok, sin x-api-key', async () => {
    const res = await llamar({ method: 'GET', path: '/health', body: '', headers: {} });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'ranking', checks: { mongo: 'ok' } });
  });

  test('GET /health sin poder conectar a Mongo → 503 degraded', async () => {
    jest.spyOn(db, 'conectar').mockRejectedValue(new Error('connect ECONNREFUSED'));
    const res = await llamar({ method: 'GET', path: '/health', body: '', headers: {} });
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', checks: { mongo: 'down' } });
  });

  test('GET /health ve una caída de Mongo después de haber conectado → 503', async () => {
    // Se cierra la conexión por debajo de db.js: conectar() sigue devolviendo la promesa ya resuelta de la primera vez,
    // así que /health tiene que mirar el estado real.
    await mongoose.disconnect();
    try {
      const res = await llamar({ method: 'GET', path: '/health', body: '', headers: {} });
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ status: 'degraded', checks: { mongo: 'down' } });
    } finally {
      await db.desconectar();
      await db.conectar();
    }
  });

  test('sin X-Request-Id usa el requestId de AWS', async () => {
    const res = await handler({ ...evento({ headers: {} }), headers: {} });
    expect(JSON.parse(res.body).requestId).toBe('aws-req');
  });
});
