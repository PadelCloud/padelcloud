import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api/errors.js';
import { erroresHorario } from '../src/features/clubes/horario.js';
import { sinDetallesInternos } from '../src/features/clubes/errores.js';

const validacion = (...details) => new ApiError(400, { error: 'VALIDATION_ERROR', message: 'Los datos no son válidos', details });

// El backend valida el horario con Mongoose: los errores de una franja llegan con su ruta (horario.0.cierre).
// El formulario edita una sola franja, con un campo «Abre» y otro «Cierra».
describe('erroresHorario (clubes)', () => {
  it('pone el error de la hora de cierre en «Cierra»', () => {
    expect(erroresHorario(validacion({ field: 'horario.0.cierre', message: 'Debe ser posterior a la apertura' }))).toEqual({
      apertura: undefined,
      cierre: 'Debe ser posterior a la apertura',
    });
  });

  it('pone el error de la hora de apertura en «Abre»', () => {
    expect(erroresHorario(validacion({ field: 'horario.0.apertura', message: 'Debe tener el formato HH:MM' })).apertura).toBe('Debe tener el formato HH:MM');
  });

  it('pone en «Abre» un error del horario entero (el del mock o el de la lista)', () => {
    expect(erroresHorario(validacion({ field: 'horario', message: 'Indica al menos una franja' })).apertura).toBe('Indica al menos una franja');
  });

  it('no coge errores de otros campos', () => {
    expect(erroresHorario(validacion({ field: 'nombre', message: 'Es obligatorio' }))).toEqual({ apertura: undefined, cierre: undefined });
  });

  it.each([['sin error', null], ['un error que no es de la API', new TypeError('x')]])('%s no da nada', (_caso, err) => {
    expect(erroresHorario(err)).toEqual({ apertura: undefined, cierre: undefined });
  });
});

// El 503 del geocoding dice qué dependencia ha fallado (details: [{ field: 'dependency', message: 'geocoding' }]):
// sirve para el log, no para el admin.
describe('sinDetallesInternos (clubes)', () => {
  const geocodingCaido = () =>
    new ApiError(503, {
      error: 'SERVICE_UNAVAILABLE',
      message: 'El servicio de búsqueda de direcciones no responde, inténtalo más tarde',
      details: [{ field: 'dependency', message: 'geocoding' }],
      requestId: 'r1',
    });

  it('quita el detalle de la dependencia y deja el resto del error', () => {
    const err = sinDetallesInternos(geocodingCaido());
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE', requestId: 'r1', details: [] });
    expect(err.message).toBe('El servicio de búsqueda de direcciones no responde, inténtalo más tarde');
  });

  it('quita también el detalle de SPACE caído', () => {
    const err = new ApiError(503, { error: 'SERVICE_UNAVAILABLE', message: 'SPACE no responde', details: [{ field: 'dependency', message: 'space' }] });
    expect(sinDetallesInternos(err).details).toEqual([]);
  });

  it('deja tal cual los detalles de validación', () => {
    const err = validacion({ field: 'direccion', message: 'No se encuentra la dirección' });
    expect(sinDetallesInternos(err)).toBe(err);
  });

  it.each([['sin error', null], ['un error que no es de la API', new TypeError('x')]])('%s lo devuelve igual', (_caso, err) => {
    expect(sinDetallesInternos(err)).toBe(err);
  });
});
