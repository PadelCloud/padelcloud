// Comprobaciones comunes de los tests de componente.
const AppError = require('../../src/errors/AppError');

// Formato común de error (comunicacion.md §4), con el requestId que devuelve la cabecera X-Request-Id.
function expectError(res, status, error, details) {
  expect(res.status).toBe(status);
  expect(res.headers['x-request-id']).toBeDefined();
  expect(res.body).toMatchObject({ error, message: expect.any(String), requestId: res.headers['x-request-id'] });
  if (details) expect(res.body.details).toEqual(details);
}

// Lo que lanza nuestro cliente de SPACE (mockeado) cuando SPACE no responde.
const spaceDown = () =>
  new AppError(503, 'SERVICE_UNAVAILABLE', 'SPACE no responde', [{ field: 'dependency', message: 'space' }]);

// Lo que lanza nuestro cliente de geocoding (mockeado) cuando Nominatim no responde o su breaker está abierto.
const geocodingDown = () =>
  new AppError(503, 'SERVICE_UNAVAILABLE', 'Nominatim no responde', [{ field: 'dependency', message: 'geocoding' }]);

// Lo que lanza cuando Nominatim no encuentra la dirección.
const direccionNoEncontrada = () =>
  new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', [{ field: 'direccion', message: 'No se encuentra la dirección' }]);

module.exports = { expectError, spaceDown, geocodingDown, direccionNoEncontrada };
