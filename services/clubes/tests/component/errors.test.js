const express = require('express');
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../../src/app');
const AppError = require('../../src/errors/AppError');
const requestId = require('../../src/middlewares/requestId');
const { errorHandler } = require('../../src/middlewares/errors');

// App mínima con los middlewares reales y una ruta que lanza el error que se quiere comprobar.
function appThrowing(err) {
  return express()
    .use(requestId)
    .get('/boom', () => {
      throw err;
    })
    .use(errorHandler);
}

const boom = (err) => request(appThrowing(err)).get('/boom').set('X-Request-Id', 'req-1');

const Prueba = mongoose.model(
  'PruebaErrores',
  new mongoose.Schema({
    nombre: { type: String, required: [true, 'Es obligatorio'] },
    precioHora: { type: Number, min: [0, 'No puede ser negativo'] },
  }),
);

describe('Formato de errores (comunicacion.md §4)', () => {
  test('una ruta que no existe devuelve 404 NOT_FOUND con el requestId', async () => {
    const res = await request(app).get('/api/v1/no-existe').set('X-Request-Id', 'req-404');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'NOT_FOUND', message: expect.any(String), requestId: 'req-404' });
  });

  test('un cuerpo que no es JSON válido devuelve 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/v1/no-existe')
      .set('Content-Type', 'application/json')
      .set('X-Request-Id', 'req-json')
      .send('{roto');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: 'VALIDATION_ERROR',
      message: expect.any(String),
      details: [{ field: 'body', message: expect.any(String) }],
      requestId: 'req-json',
    });
  });

  test('un AppError sale con su estado, código, mensaje y details', async () => {
    const details = [{ field: 'maxPistas', message: '2/2' }];
    const res = await boom(new AppError(403, 'PLAN_LIMIT_EXCEEDED', 'El club ha alcanzado el límite de 2 pistas', details));

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: 'PLAN_LIMIT_EXCEEDED',
      message: 'El club ha alcanzado el límite de 2 pistas',
      details,
      requestId: 'req-1',
    });
  });

  test('un AppError sin details no incluye el campo details', async () => {
    const res = await boom(new AppError(404, 'NOT_FOUND', 'El club no existe'));

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'NOT_FOUND', message: 'El club no existe', requestId: 'req-1' });
  });

  test('un error de validación de Mongoose devuelve 400 VALIDATION_ERROR con un detalle por campo', async () => {
    const res = await boom(new Prueba({ precioHora: -1 }).validateSync());

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.details).toHaveLength(2);
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        { field: 'nombre', message: 'Es obligatorio' },
        { field: 'precioHora', message: 'No puede ser negativo' },
      ]),
    );
  });

  test('un valor con tipo incorrecto no expone el mensaje interno de Mongoose', async () => {
    const res = await boom(new Prueba({ nombre: 'Pista 1', precioHora: 'caro' }).validateSync());

    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ field: 'precioHora', message: 'No tiene un formato válido' }]);
    expect(JSON.stringify(res.body)).not.toMatch(/Cast to/);
  });

  test('un ObjectId mal formado devuelve 400 INVALID_ID con el campo id', async () => {
    const res = await boom(new mongoose.Error.CastError('ObjectId', 'abc', '_id'));

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: 'INVALID_ID',
      message: expect.any(String),
      details: [{ field: 'id', message: expect.any(String) }],
      requestId: 'req-1',
    });
  });

  test('otro error de conversión de Mongoose devuelve 400 VALIDATION_ERROR', async () => {
    const res = await boom(new mongoose.Error.CastError('Number', 'caro', 'precioHora'));

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      error: 'VALIDATION_ERROR',
      details: [{ field: 'precioHora', message: 'No tiene un formato válido' }],
    });
  });

  test('un error inesperado devuelve 500 INTERNAL_ERROR sin traza ni mensaje interno y lo registra', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await boom(new Error('MongoServerError: credenciales secretas'));

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'INTERNAL_ERROR', message: expect.any(String), requestId: 'req-1' });
    expect(JSON.stringify(res.body)).not.toMatch(/secretas|stack/);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('req-1'), expect.any(Error));
  });
});
