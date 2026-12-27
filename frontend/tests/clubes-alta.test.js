import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api/errors.js';
import { clubYaDadoDeAlta } from '../src/features/clubes/alta.js';

// Si el gateway corta el alta por tiempo pero clubes termina de crear el club, el admin ve un error y,
// al reintentar, POST /clubes da 409 CONFLICT («Ya administras un club»): el club ya existe.
describe('clubYaDadoDeAlta (clubes)', () => {
  it('un 409 CONFLICT del alta significa que el admin ya tiene su club', () => {
    expect(clubYaDadoDeAlta(new ApiError(409, { error: 'CONFLICT', message: 'Ya administras un club' }))).toBe(true);
  });

  it.each([
    ['un 400 de validación', new ApiError(400, { error: 'VALIDATION_ERROR' })],
    ['un 503 del geocoding o de SPACE', new ApiError(503, { error: 'SERVICE_UNAVAILABLE' })],
    ['un 503 del gateway por tiempo', new ApiError(503)],
    ['un 409 con otro código', new ApiError(409, { error: 'PLAN_DOWNGRADE_CONFLICT' })],
    ['un error que no es de la API', new TypeError('fallo')],
    ['nada', undefined],
  ])('%s no lo es', (_caso, err) => {
    expect(clubYaDadoDeAlta(err)).toBe(false);
  });
});
