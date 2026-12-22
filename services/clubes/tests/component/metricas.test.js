// Métricas de Prometheus (A8): GET /metrics y lo que cuenta cada petición. Prometheus lee
// clubes:3000/metrics cada 15 s (infra/monitoring/prometheus/prometheus.yml).
jest.mock('../../src/events/broker', () => ({ getChannel: jest.fn(() => null), isConnected: jest.fn(() => false) }));
jest.mock('../../src/clients/space');
// La baja del club borra sus fotos de R2 (B8).
jest.mock('../../src/clients/s3');

const request = require('supertest');
const app = require('../../src/app');
const Club = require('../../src/models/Club');
const OutboxEvent = require('../../src/models/OutboxEvent');
const relay = require('../../src/events/relay');
const geocoding = require('../../src/clients/geocoding');
const space = require('../../src/clients/space');
const { tokenAdmin, bearer } = require('../helpers/auth');
const { datosClub, crearClub, SEVILLA } = require('../helpers/clubes');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { geocodingDown } = require('../helpers/errors');
const { metricValue } = require('../helpers/metrics');

const NO_EXISTE = '6751a0c2e4b0a1b2c3d4e5aa';
const PISTA_NO_EXISTE = '6751a0c2e4b0a1b2c3d4e5bb';

const requests = (labels) => metricValue('http_requests_total', labels);

// Cuánto cambia una métrica mientras se ejecuta `action`.
async function delta(read, action) {
  const before = await read();
  await action();
  return (await read()) - before;
}

describe('GET /metrics sin Mongo conectado', () => {
  test('responde en el acto: leer las métricas no espera a la base de datos', async () => {
    const res = await request(app).get('/metrics');

    expect(res.status).toBe(200);
    expect(res.text).toContain('outbox_eventos_pendientes');
  });

  // Una serie que nace ya en 1 no cuenta en increase() de Prometheus: no tiene una muestra anterior.
  test.each([
    ['cache_consultas_total', { cache: 'geocoding', resultado: 'acierto' }],
    ['cache_consultas_total', { cache: 'listado', resultado: 'fallo' }],
    ['cache_consultas_total', { cache: 'planes', resultado: 'acierto' }],
    ['dependencia_llamadas_total', { dependencia: 'geocoding', resultado: 'encontrada' }],
    ['dependencia_llamadas_total', { dependencia: 'geocoding', resultado: 'descartada' }],
    ['eventos_publicados_total', { type: 'club.creado', resultado: 'ok' }],
    ['eventos_publicados_total', { type: 'pista.eliminada', resultado: 'error' }],
  ])('crea a 0 desde el arranque la serie %s %o', async (name, labels) => {
    const { text } = await request(app).get('/metrics');

    const series = `${name}{${Object.entries(labels).map(([k, v]) => `${k}="${v}"`).join(',')}}`;
    expect(text.split('\n').some((line) => line.startsWith(`${series} `))).toBe(true);
  });
});

describe('con Mongo conectado', () => {
  beforeAll(connectDb, DB_TIMEOUT);
  afterAll(disconnectDb);

  beforeEach(() => {
    space.getContract.mockResolvedValue({ plan: 'basico', addOns: { packPistas: 0, packReservas: 0 } });
    space.evaluateFeature.mockResolvedValue({ allowed: false });
    jest.spyOn(geocoding, 'geocode').mockResolvedValue({ ...SEVILLA });
  });

  afterEach(async () => {
    jest.resetAllMocks();
    jest.restoreAllMocks();
    await relay.stop();
    await Promise.all([Club.deleteMany({}), OutboxEvent.deleteMany({})]);
  });

  describe('GET /metrics', () => {
    test('responde 200 sin token, en el formato de texto de Prometheus, con las métricas por defecto de Node', async () => {
      const res = await request(app).get('/metrics');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/^text\/plain; version=0\.0\.4/);
      expect(res.text).toContain('# TYPE http_requests_total counter');
      expect(res.text).toContain('# TYPE http_request_duration_seconds histogram');
      expect(res.text).toContain('process_cpu_user_seconds_total');
      expect(res.text).toContain('nodejs_eventloop_lag_seconds');
    });

    test('expone las métricas de negocio de clubes aunque aún no hayan sumado nada', async () => {
      const res = await request(app).get('/metrics');

      [
        'clubes_creados_total',
        'clubes_eliminados_total',
        'dependencia_llamadas_total',
        'dependencia_duracion_segundos',
        'cache_consultas_total',
        'circuito_estado',
        'eventos_publicados_total',
        'outbox_eventos_pendientes',
      ].forEach((name) => expect(res.text).toContain(`# TYPE ${name} `));
    });
  });

  describe('http_requests_total y http_request_duration_seconds', () => {
    test('el contador de peticiones sube tras una llamada, con el método, la ruta y el estado', async () => {
      const labels = { method: 'GET', route: '/api/v1/clubes/:id', status: '404' };

      expect(await delta(() => requests(labels), () => request(app).get(`/api/v1/clubes/${NO_EXISTE}`))).toBe(1);
    });

    test('la ruta va como patrón y nunca con el id de la URL', async () => {
      await request(app).get(`/api/v1/clubes/${NO_EXISTE}`);

      const { text } = await request(app).get('/metrics');
      expect(text).not.toContain(NO_EXISTE);
    });

    test('las rutas de pistas, montadas dentro del club, llevan también su patrón completo', async () => {
      const labels = { method: 'GET', route: '/api/v1/clubes/:id/pistas/:pistaId' };

      expect(await delta(() => requests(labels), () => request(app).get(`/api/v1/clubes/${NO_EXISTE}/pistas/${PISTA_NO_EXISTE}`))).toBe(1);
    });

    test('la raíz de un recurso sale sin barra final', async () => {
      const club = await crearClub();
      const labels = { method: 'GET', route: '/api/v1/clubes/:id/pistas', status: '200' };

      expect(await delta(() => requests(labels), () => request(app).get(`/api/v1/clubes/${club.id}/pistas`))).toBe(1);
    });

    test('una petición rechazada antes de llegar al controlador (sin token) cuenta en su ruta con su estado', async () => {
      const labels = { method: 'POST', route: '/api/v1/clubes', status: '401' };

      expect(await delta(() => requests(labels), () => request(app).post('/api/v1/clubes').send(datosClub()))).toBe(1);
    });

    test('una petición dentro de un recurso que no llega a ninguna de sus rutas cuenta como <base>/*, sin la URL', async () => {
      const labels = { method: 'PATCH', route: '/api/v1/clubes/*', status: '404' };

      expect(await delta(() => requests(labels), () => request(app).patch(`/api/v1/clubes/${NO_EXISTE}`))).toBe(1);
    });

    test('Swagger UI, servido sin rutas propias, cuenta como /api/v1/docs/*', async () => {
      const labels = { method: 'GET', route: '/api/v1/docs/*', status: '200' };

      expect(await delta(() => requests(labels), () => request(app).get('/api/v1/docs/'))).toBe(1);
    });

    test('una ruta que no existe cuenta como unmatched, sin la URL pedida', async () => {
      const labels = { method: 'GET', route: 'unmatched', status: '404' };

      expect(await delta(() => requests(labels), () => request(app).get('/api/v1/no-existe/123'))).toBe(1);
      const { text } = await request(app).get('/metrics');
      expect(text).not.toContain('no-existe');
    });

    test('mide la duración de cada petición en el histograma', async () => {
      const count = () => metricValue('http_request_duration_seconds_count', { method: 'GET', route: '/health' });

      expect(await delta(count, () => request(app).get('/health'))).toBe(1);
    });
  });

  describe('GET /metrics con Mongo colgado', () => {
    test.each([
      ['falla', () => Promise.reject(new Error('Mongo no responde'))],
      ['no responde', () => new Promise(() => {})],
    ])('si contar el outbox %s, responde en el acto con el resto de métricas', async (_caso, countDocuments) => {
      jest.spyOn(OutboxEvent, 'countDocuments').mockImplementation(countDocuments);

      const res = await request(app).get('/metrics').timeout(2000);

      expect(res.status).toBe(200);
      expect(res.text).toContain('http_requests_total');
    });
  });

  describe('clubes_creados_total y clubes_eliminados_total', () => {
    const creados = () => metricValue('clubes_creados_total');
    const eliminados = () => metricValue('clubes_eliminados_total');
    const postClub = () => request(app).post('/api/v1/clubes').set('Authorization', bearer(tokenAdmin())).send(datosClub());

    test('suma uno por cada alta de club', async () => {
      expect(await delta(creados, async () => expect((await postClub()).status).toBe(201))).toBe(1);
    });

    test('un alta que falla no suma', async () => {
      geocoding.geocode.mockRejectedValue(geocodingDown());

      expect(await delta(creados, async () => expect((await postClub()).status).toBe(503))).toBe(0);
    });

    test('el alta cuenta aunque falle guardar su evento: el club ya está creado', async () => {
      jest.spyOn(OutboxEvent, 'fromEvent').mockRejectedValue(new Error('Mongo no responde'));
      jest.spyOn(console, 'error').mockImplementation(() => {});

      expect(await delta(creados, async () => expect((await postClub()).status).toBe(500))).toBe(1);
      expect(await Club.countDocuments()).toBe(1);
    });

    test('suma uno por cada baja de club', async () => {
      const club = await crearClub();
      const remove = () => request(app).delete(`/api/v1/clubes/${club.id}`).set('Authorization', bearer(tokenAdmin()));

      expect(await delta(eliminados, async () => expect((await remove()).status).toBe(204))).toBe(1);
    });
  });
});
