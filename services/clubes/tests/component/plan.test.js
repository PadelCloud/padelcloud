const express = require('express');
const request = require('supertest');
const requestId = require('../../src/middlewares/requestId');
const { errorHandler } = require('../../src/middlewares/errors');
const AppError = require('../../src/errors/AppError');
const space = require('../../src/clients/space');
const { requireFeature, requireLimit } = require('../../src/middlewares/plan');

// En los tests in-process se mockea nuestro cliente de SPACE (infra/pricing/README.md §8).
jest.mock('../../src/clients/space');

const CLUB = '65a000000000000000000002';
const REQUEST_ID = 'req-plan';
const countPistas = jest.fn();

// App mínima con los middlewares reales: las rutas de pistas, fotos y suscripción llegan con B4, B7 y B8.
const app = express()
  .use(requestId)
  .get('/clubes/:id/destacado', requireFeature('destacadoCercania'), (req, res) => res.json({ ok: true }))
  .post('/clubes/:id/pistas', requireLimit('maxPistas', countPistas), (req, res) => res.status(201).json({ ok: true }))
  .use(errorHandler);

const getDestacado = () => request(app).get(`/clubes/${CLUB}/destacado`).set('X-Request-Id', REQUEST_ID);
const postPista = () => request(app).post(`/clubes/${CLUB}/pistas`).set('X-Request-Id', REQUEST_ID);

beforeEach(() => jest.clearAllMocks());

const spaceDown = () => new AppError(503, 'SERVICE_UNAVAILABLE', 'SPACE no responde', [{ field: 'dependency', message: 'space' }]);

describe('requireFeature', () => {
  test('deja pasar si el plan del club incluye la funcionalidad', async () => {
    space.evaluateFeature.mockResolvedValue({ allowed: true });

    const res = await getDestacado();

    expect(res.status).toBe(200);
    expect(space.evaluateFeature).toHaveBeenCalledWith(CLUB, 'destacadoCercania', { requestId: REQUEST_ID });
  });

  test('devuelve 403 FEATURE_NOT_IN_PLAN si el plan no la incluye', async () => {
    space.evaluateFeature.mockResolvedValue({ allowed: false });

    const res = await getDestacado();

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: 'FEATURE_NOT_IN_PLAN',
      message: expect.any(String),
      details: [{ field: 'destacadoCercania', message: expect.any(String) }],
      requestId: REQUEST_ID,
    });
  });

  test('devuelve 503 si SPACE no responde, sin regalar la funcionalidad', async () => {
    space.evaluateFeature.mockRejectedValue(spaceDown());

    const res = await getDestacado();

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ error: 'SERVICE_UNAVAILABLE', details: [{ field: 'dependency', message: 'space' }] });
  });
});

describe('requireLimit', () => {
  test('deja pasar si el club aún tiene margen', async () => {
    space.getLimit.mockResolvedValue({ limit: 2, used: null });
    countPistas.mockResolvedValue(1);

    const res = await postPista();

    expect(res.status).toBe(201);
    expect(space.getLimit).toHaveBeenCalledWith(CLUB, 'maxPistas', { requestId: REQUEST_ID });
    expect(countPistas).toHaveBeenCalledWith(expect.objectContaining({ params: { id: CLUB } }));
  });

  test('devuelve 403 PLAN_LIMIT_EXCEEDED con el uso si el club ha llegado al límite', async () => {
    space.getLimit.mockResolvedValue({ limit: 2, used: null });
    countPistas.mockResolvedValue(2);

    const res = await postPista();

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: 'PLAN_LIMIT_EXCEEDED',
      message: expect.any(String),
      details: [{ field: 'maxPistas', message: '2/2' }],
      requestId: REQUEST_ID,
    });
  });

  test('con un límite ilimitado deja pasar siempre', async () => {
    space.getLimit.mockResolvedValue({ limit: Infinity, used: null });
    countPistas.mockResolvedValue(500);

    const res = await postPista();

    expect(res.status).toBe(201);
    expect(space.getLimit).toHaveBeenCalledWith(CLUB, 'maxPistas', { requestId: REQUEST_ID });
  });

  test('un límite a 0 es una funcionalidad fuera del plan: 403 FEATURE_NOT_IN_PLAN', async () => {
    space.getLimit.mockResolvedValue({ limit: 0, used: null });
    countPistas.mockResolvedValue(0);

    const res = await postPista();

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FEATURE_NOT_IN_PLAN');
  });

  test('devuelve 503 si SPACE no responde, sin contar el uso', async () => {
    space.getLimit.mockRejectedValue(spaceDown());

    const res = await postPista();

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('SERVICE_UNAVAILABLE');
    expect(countPistas).not.toHaveBeenCalled();
  });
});
