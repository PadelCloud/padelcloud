const mongoose = require('mongoose');
const AppError = require('../errors/AppError');

const BAD_FORMAT = 'No tiene un formato válido';
const { CastError, ValidationError } = mongoose.Error;

// Los errores de conversión de Mongoose llevan mensajes internos ("Cast to Number failed…").
const fieldMessage = (err) => (err instanceof CastError ? BAD_FORMAT : err.message);
const publicField = (path) => (path === '_id' ? 'id' : path);

const validationError = (details) => new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', details);

function fromValidationError(err) {
  const details = Object.entries(err.errors).map(([field, e]) => ({ field, message: fieldMessage(e) }));
  return validationError(details);
}

function fromCastError(err) {
  if (err.kind === 'ObjectId') {
    return new AppError(400, 'INVALID_ID', 'El identificador no tiene un formato válido', [
      { field: publicField(err.path), message: 'Debe ser un ObjectId de 24 caracteres hexadecimales' },
    ]);
  }
  return validationError([{ field: publicField(err.path), message: BAD_FORMAT }]);
}

// Traduce los errores conocidos al formato común; null si es un error inesperado.
function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err instanceof ValidationError) return fromValidationError(err);
  if (err instanceof CastError) return fromCastError(err);
  if (err.type === 'entity.parse.failed') return validationError([{ field: 'body', message: 'No es JSON válido' }]);
  return null;
}

function notFound(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', 'El recurso no existe'));
}

function errorHandler(err, req, res, _next) {
  let appError = toAppError(err);
  if (!appError) {
    console.error(`[${req.id}] Error no controlado:`, err);
    appError = new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
  }
  const body = { error: appError.code, message: appError.message };
  if (appError.details) body.details = appError.details;
  body.requestId = req.id;
  res.status(appError.status).json(body);
}

module.exports = { notFound, errorHandler };
