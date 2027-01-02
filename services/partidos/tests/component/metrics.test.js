const request = require('supertest');
const app = require('../../src/app');
const AppError = require('../../src/errors/AppError');
const Partido = require('../../src/models/partido');
const partidos = require('../../src/services/partidos');
const { tokenJugador, tokenAdmin, newId } = require('../helpers/tokens');

/** Cuántas peticiones lleva una serie de `http_requests_total`; 0 si todavía no existe. */
async function peticiones(method, route, status) {
  const { text } = await request(app).get('/metrics');
  const serie = `http_requests_total{method="${method}",route="${route}",status="${status}"} `;
  const linea = text.split('\n').find((l) => l.startsWith(serie));
  return linea ? Number(linea.slice(serie.length)) : 0;
}

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

// Los paneles de Grafana filtran por route=~"/api/.*": un error sin el prefijo no saldría en «Errores 5xx».
describe('http_requests_total: la ruta de las peticiones que acaban en error', () => {
  afterEach(() => jest.restoreAllMocks());

  test('un 503 lleva la ruta completa, con :id en vez del id real', async () => {
    jest.spyOn(partidos, 'obtener').mockRejectedValue(new AppError(503, 'SERVICE_UNAVAILABLE', 'Reservas no disponible'));

    const res = await request(app).get(`/api/v1/partidos/${newId()}`).set(bearer(tokenJugador()));

    expect(res.status).toBe(503);
    expect(await peticiones('GET', '/api/v1/partidos/:id', 503)).toBe(1);
  });

  test('un acierto y un error de la misma ruta solo se distinguen por el estado', async () => {
    jest.spyOn(partidos, 'obtener').mockResolvedValue(new Partido({ jugadores: [] }));

    await request(app).get(`/api/v1/partidos/${newId()}`).set(bearer(tokenJugador()));

    expect(await peticiones('GET', '/api/v1/partidos/:id', 200)).toBe(1);
  });

  test.each([
    ['partidos', tokenAdmin],
    ['torneos', tokenJugador],
  ])('un 403 al crear en /%s lleva su ruta', async (recurso, token) => {
    const res = await request(app).post(`/api/v1/${recurso}`).set(bearer(token())).send({});

    expect(res.status).toBe(403);
    expect(await peticiones('POST', `/api/v1/${recurso}`, 403)).toBe(1);
  });

  test('un 401 no llega a ninguna ruta: lleva el prefijo del recurso', async () => {
    const res = await request(app).get(`/api/v1/torneos/${newId()}`);

    expect(res.status).toBe(401);
    expect(await peticiones('GET', '/api/v1/torneos', 401)).toBe(1);
  });

  test('una ruta que no existe cuenta como unmatched, sin una serie por cada URL', async () => {
    await request(app).get('/api/v1/no-existe');

    expect(await peticiones('GET', 'unmatched', 404)).toBe(1);
  });
});
