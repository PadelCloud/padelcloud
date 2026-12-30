// Fallos de otros servicios → 503 SERVICE_UNAVAILABLE con la dependencia que ha fallado
// (comunicacion.md §4). Los AppError (404, 403…) pasan tal cual.
const { AppError } = require('./AppError');

const noDisponible = (dependencia) => new AppError(
  503,
  'SERVICE_UNAVAILABLE',
  `El servicio de ${dependencia} no está disponible, inténtalo más tarde`,
  [{ field: 'dependency', message: dependencia }],
);

async function llamarA(dependencia, llamada) {
  try {
    return await llamada();
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error(`[${dependencia}]`, err.message);
    throw noDisponible(dependencia);
  }
}

module.exports = { llamarA, noDisponible };
