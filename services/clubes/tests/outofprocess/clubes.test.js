// Ciclo de vida de un club contra el contenedor, con Mongo, RabbitMQ y el mock de SPACE de verdad.
// Solo el geocoding es de mentira. Desde services/clubes:
//   docker compose -f docker-compose.yml -f docker-compose.test.yml up --build --wait
// La base de datos no se vacía entre ejecuciones: cada test usa cuentas y nombres nuevos.
const { randomUUID } = require('node:crypto');
const { client } = require('../helpers/http');
const broker = require('../helpers/broker');
const { waitFor } = require('../helpers/waitFor');
const { nuevoAdmin, nuevoJugador } = require('../helpers/tokensDesarrollo');
const { expectError } = require('../helpers/errors');
const { datosClub } = require('../helpers/clubes');
const { sevilla, malaga, caida } = require('../geocoding-stub/direcciones.json');

const CLUBES = '/api/v1/clubes';
const api = client(process.env.CLUBES_URL || 'http://localhost:3001');

const geo = ({ lat, lng }) => ({ lat, lng });
const enSevilla = (overrides) => datosClub({ direccion: sevilla.direccion, ...overrides });

async function darDeAlta(overrides) {
  const admin = nuevoAdmin();
  const { status, headers, body } = await api.post(CLUBES, { token: admin.token, body: enSevilla(overrides) });
  expect(status).toBe(201);
  return { admin, club: body, location: headers.location };
}

async function crearPista(club, admin, nombre) {
  const body = { nombre, tipo: 'cristal', exterior: true, precioHora: 20 };
  const res = await api.post(`${CLUBES}/${club.id}/pistas`, { token: admin.token, body });
  expect(res.status).toBe(201);
  return res.body;
}

describe('alta de un club', () => {
  test('201 con Location, las coordenadas del geocoding y el plan Básico que da SPACE; se lee sin token', async () => {
    const { club, location } = await darDeAlta({ nombre: 'Club Alta' });

    expect(club).toMatchObject({ nombre: 'Club Alta', geo: geo(sevilla), plan: 'basico', destacado: false });
    expect(location).toBe(`${CLUBES}/${club.id}`);
    expect(await api.get(location)).toMatchObject({ status: 200, body: club });
  });

  test('401 UNAUTHORIZED sin token y 403 FORBIDDEN con el de un jugador', async () => {
    expectError(await api.post(CLUBES, { body: enSevilla() }), 401, 'UNAUTHORIZED');
    expectError(await api.post(CLUBES, { token: nuevoJugador().token, body: enSevilla() }), 403, 'FORBIDDEN');
  });

  test('409 CONFLICT si el admin ya tiene un club', async () => {
    const { admin } = await darDeAlta();

    expectError(await api.post(CLUBES, { token: admin.token, body: enSevilla() }), 409, 'CONFLICT');
  });

  test('400 VALIDATION_ERROR en direccion si el geocoding no la encuentra', async () => {
    const res = await api.post(CLUBES, { token: nuevoAdmin().token, body: enSevilla({ direccion: 'Calle Que No Existe 1' }) });

    expectError(res, 400, 'VALIDATION_ERROR', [{ field: 'direccion', message: expect.any(String) }]);
  });

  test('503 si el geocoding falla, y el admin puede repetir el alta', async () => {
    const { token } = nuevoAdmin();

    const fallida = await api.post(CLUBES, { token, body: enSevilla({ direccion: caida.direccion }) });
    const repetida = await api.post(CLUBES, { token, body: enSevilla() });

    expectError(fallida, 503, 'SERVICE_UNAVAILABLE', [{ field: 'dependency', message: 'geocoding' }]);
    expect(repetida.status).toBe(201);
  });
});

describe('listado ?cerca=', () => {
  test('ordena los clubes por distancia, con distanciaKm y X-Total-Count', async () => {
    const nombre = `Club ${randomUUID()}`;
    const { club: lejano } = await darDeAlta({ nombre, direccion: malaga.direccion });
    const { club: cercano } = await darDeAlta({ nombre });

    const res = await api.get(`${CLUBES}?cerca=${sevilla.lat},${sevilla.lng}&q=${encodeURIComponent(nombre)}`);

    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('2');
    expect(res.body.map(({ id }) => id)).toEqual([cercano.id, lejano.id]);
    expect(res.body[0].distanciaKm).toBe(0);
    expect(res.body[1].distanciaKm).toBeGreaterThan(100);
  });

  test('400 VALIDATION_ERROR si cerca no son unas coordenadas', async () => {
    expectError(await api.get(`${CLUBES}?cerca=sevilla`), 400, 'VALIDATION_ERROR', [
      { field: 'cerca', message: expect.any(String) },
    ]);
  });
});

describe('edición de un club', () => {
  test('200 con los datos y las coordenadas nuevas, que también salen en el siguiente GET', async () => {
    const { admin, club } = await darDeAlta();

    const cambios = enSevilla({ nombre: 'Club Mudado', direccion: malaga.direccion });
    const editado = await api.put(`${CLUBES}/${club.id}`, { token: admin.token, body: cambios });

    expect(editado).toMatchObject({ status: 200, body: { ...cambios, id: club.id, geo: geo(malaga) } });
    expect((await api.get(`${CLUBES}/${club.id}`)).body).toEqual(editado.body);
  });

  test('403 FORBIDDEN si el club es de otro admin y 400 VALIDATION_ERROR si falta un campo; el club no cambia', async () => {
    const { admin, club } = await darDeAlta();
    const ruta = `${CLUBES}/${club.id}`;

    expectError(await api.put(ruta, { token: nuevoAdmin().token, body: enSevilla({ nombre: 'Otro' }) }), 403, 'FORBIDDEN');
    expectError(await api.put(ruta, { token: admin.token, body: { nombre: 'Solo nombre' } }), 400, 'VALIDATION_ERROR');
    expect((await api.get(ruta)).body).toEqual(club);
  });
});

describe('baja de un club', () => {
  test('204, deja de existir y el admin puede dar de alta otro', async () => {
    const { admin, club } = await darDeAlta();
    const ruta = `${CLUBES}/${club.id}`;

    expect(await api.delete(ruta, admin)).toMatchObject({ status: 204, body: null });

    expectError(await api.get(ruta), 404, 'NOT_FOUND');
    expectError(await api.delete(ruta, admin), 404, 'NOT_FOUND');
    expect((await api.post(CLUBES, { token: admin.token, body: enSevilla() })).status).toBe(201);
  });

  test('403 FORBIDDEN si el club es de otro admin, y el club sigue ahí', async () => {
    const { club } = await darDeAlta();
    const ruta = `${CLUBES}/${club.id}`;

    expectError(await api.delete(ruta, nuevoAdmin()), 403, 'FORBIDDEN');
    expect((await api.get(ruta)).status).toBe(200);
  });
});

describe('eventos en RabbitMQ', () => {
  let rabbit;
  beforeAll(async () => {
    rabbit = await broker.connect();
  });
  afterAll(() => rabbit.close());

  test('alta y baja: club.creado, las pistas y club.eliminado el último, con el sobre común', async () => {
    const recibidos = await rabbit.listen('club.*', 'pista.*');
    const { admin, club } = await darDeAlta({ nombre: 'Club Eventos' });
    const pistas = [await crearPista(club, admin, 'Pista 1'), await crearPista(club, admin, 'Pista 2')];
    await api.delete(`${CLUBES}/${club.id}`, admin);

    const delClub = () => recibidos.filter(({ event }) => event.data.clubId === club.id);
    const eventos = await waitFor(delClub, (todos) => todos.some(({ routingKey }) => routingKey === 'club.eliminado'));

    const eliminada = ({ id }) => ['pista.eliminada', { pistaId: id, clubId: club.id }];
    expect(eventos.map(({ routingKey, event }) => [routingKey, event.data])).toEqual([
      ['club.creado', { clubId: club.id, adminId: admin.id, nombre: 'Club Eventos' }],
      ...pistas.map(({ id }) => ['pista.creada', expect.objectContaining({ pistaId: id, geo: geo(sevilla) })]),
      ...pistas.map(eliminada),
      ['club.eliminado', { clubId: club.id, adminId: admin.id }],
    ]);
    for (const { routingKey, event } of eventos) {
      expect(event).toMatchObject({ id: expect.any(String), type: routingKey, version: 1, source: 'clubes' });
    }
  });

  // Hasta aquí llega clubes; que Reservas cancele las reservas es un escenario de tests/integration.
  test('baja: a la cola de Reservas le llega un pista.eliminada por cada pista', async () => {
    const { admin, club } = await darDeAlta();
    const pistas = [await crearPista(club, admin, 'Pista 1'), await crearPista(club, admin, 'Pista 2')];
    await api.delete(`${CLUBES}/${club.id}`, admin);

    const eliminadas = (eventos) =>
      eventos.filter(({ type, data }) => type === 'pista.eliminada' && data.clubId === club.id).map(({ data }) => data.pistaId);
    const eventos = await rabbit.take('reservas.events', (todos) => eliminadas(todos).length === pistas.length);

    expect(eliminadas(eventos)).toEqual(pistas.map(({ id }) => id));
  });
});
