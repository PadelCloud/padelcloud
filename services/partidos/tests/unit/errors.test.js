const express = require('express');
const request = require('supertest');
const { Types } = require('mongoose');
const Partido = require('../../src/models/partido');
const AppError = require('../../src/errors/AppError');
const requestId = require('../../src/middlewares/requestId');
const { errorHandler } = require('../../src/middlewares/errors');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');

const nuevoPartido = (reservaId = new Types.ObjectId()) => ({
  reservaId,
  clubId: new Types.ObjectId(),
  inicio: new Date(),
  organizadorId: new Types.ObjectId(),
});

/** App mínima: cada ruta provoca un error real y lo deja al manejador de errores del servicio. */
function appQueLanza(provocarError) {
  const app = express();
  app.use(requestId);
  app.get('/error', async (req, res) => {
    await provocarError();
    res.sendStatus(204); // Si no hay error, responde: el test falla en vez de quedarse esperando.
  });
  app.use(errorHandler);
  return app;
}

const pedir = (provocarError) => request(appQueLanza(provocarError)).get('/error').set('X-Request-Id', 'req-err');

describe('Traductor de errores (comunicacion.md §4)', () => {
  beforeAll(async () => {
    await connectDb();
    await Partido.init();
  }, DB_TIMEOUT);
  afterAll(disconnectDb);

  test('ValidationError de Mongoose → 400 VALIDATION_ERROR con un detalle por campo', async () => {
    const res = await pedir(() => Partido.create({ reservaId: 'abc', nivelObjetivo: 9 }));

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', message: expect.any(String), requestId: 'req-err' });
    const campos = res.body.details.map((d) => d.field).sort();
    expect(campos).toEqual(['clubId', 'inicio', 'nivelObjetivo', 'organizadorId', 'reservaId']);
    expect(res.body.details).toContainEqual({ field: 'nivelObjetivo', message: 'El nivel máximo es 7' });
  });

  test('resultado con un set a medias que no es el último → 400 VALIDATION_ERROR', async () => {
    const jugadores = Array.from({ length: 4 }, () => new Types.ObjectId());
    const resultado = [{ pareja1: 4, pareja2: 2 }, { pareja1: 6, pareja2: 3 }];

    const res = await pedir(() => Partido.create({ ...nuevoPartido(), estado: 'jugado', jugadores, resultado }));

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      error: 'VALIDATION_ERROR',
      details: [{ field: 'resultado', message: 'Solo el último set puede quedar a medias' }],
    });
  });

  test('VersionError (dos cambios a la vez) → 409 CONFLICT', async () => {
    const { id } = await Partido.create(nuevoPartido());
    const [uno, otro] = await Promise.all([Partido.findById(id), Partido.findById(id)]);
    await uno.set('nivelObjetivo', 3).save();

    const res = await pedir(() => otro.set('nivelObjetivo', 4).save());

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CONFLICT');
    expect((await Partido.findById(id)).nivelObjetivo).toBe(3);
  });

  test('CastError de un ObjectId → 400 INVALID_ID', async () => {
    const res = await pedir(() => Partido.findById('abc'));

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: 'INVALID_ID',
      message: expect.any(String),
      details: [{ field: '_id', message: 'Debe ser un ObjectId' }],
      requestId: 'req-err',
    });
  });

  test('CastError de otro tipo → 400 VALIDATION_ERROR', async () => {
    const res = await pedir(() => Partido.find({ nivelObjetivo: 'alto' }));

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', details: [{ field: 'nivelObjetivo' }] });
  });

  test('clave duplicada (11000) → 409 CONFLICT', async () => {
    const reservaId = new Types.ObjectId();
    await Partido.create(nuevoPartido(reservaId));

    const res = await pedir(() => Partido.create(nuevoPartido(reservaId)));

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'CONFLICT', message: expect.any(String), requestId: 'req-err' });
  });

  test('AppError → se devuelve con su código y sus detalles', async () => {
    const details = [{ field: 'estado', message: 'Ya está jugado' }];
    const res = await pedir(() => {
      throw new AppError(409, 'INVALID_STATE', 'Transición no permitida', details);
    });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'INVALID_STATE', message: 'Transición no permitida', details, requestId: 'req-err' });
  });

  test('error no previsto → 500 INTERNAL_ERROR sin el mensaje interno', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await pedir(() => {
      throw new Error('detalle interno de Mongo');
    });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'INTERNAL_ERROR', message: 'Error interno del servidor', requestId: 'req-err' });
    expect(JSON.stringify(res.body)).not.toMatch(/detalle interno/);
    console.error.mockRestore();
  });
});
