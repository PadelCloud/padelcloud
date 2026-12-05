// Convierte cualquier error en el formato común { error, message, details, requestId }.
const mongoose = require('mongoose');
const { AppError } = require('../errors/AppError');

function toAppError(err) {
  if (err instanceof AppError) return err;

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return new AppError(400, 'VALIDATION_ERROR', 'Datos no válidos', details);
  }
  if (err instanceof mongoose.Error.CastError) {
    return new AppError(400, 'INVALID_ID', `Valor no válido para ${err.path}`);
  }
  if (err.type === 'entity.parse.failed') {
    return new AppError(400, 'VALIDATION_ERROR', 'El cuerpo no es un JSON válido');
  }
  return new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
}

function notFound(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', `No existe ${req.method} ${req.originalUrl}`));
}

// Express reconoce un middleware de errores porque tiene 4 parámetros.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const appError = toAppError(err);
  if (appError.status >= 500) {
    console.error(`[${req.id}]`, err);
  }
  res.status(appError.status).json({
    error: appError.code,
    message: appError.message,
    details: appError.details,
    requestId: req.id,
  });
}

module.exports = { notFound, errorHandler };
