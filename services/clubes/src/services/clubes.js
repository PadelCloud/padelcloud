const Club = require('../models/Club');
const AppError = require('../errors/AppError');

// Un id mal formado lanza CastError, que el manejador de errores convierte en 400 INVALID_ID.
async function findById(id) {
  const club = await Club.findById(id);
  if (!club) throw new AppError(404, 'NOT_FOUND', 'El club no existe');
  return club;
}

module.exports = { findById };
