const mongoose = require('mongoose');

class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const fieldMessage = (e) => (e instanceof mongoose.Error.CastError ? 'No tiene un formato válido' : e.message);

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.entries(err.errors).map(([field, e]) => ({ field, message: fieldMessage(e) }));
    return new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', details);
  }
  if (err instanceof mongoose.Error.CastError && err.kind === 'ObjectId') {
    return new AppError(400, 'INVALID_ID', 'El identificador no tiene un formato válido', [
      { field: err.path, message: 'Debe ser un ObjectId de 24 caracteres hexadecimales' },
    ]);
  }
  if (err instanceof mongoose.Error.CastError) {
    return new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', [{ field: err.path, message: fieldMessage(err) }]);
  }
  if (err.code === 11000 && err.keyPattern?.email) {
    return new AppError(409, 'EMAIL_ALREADY_EXISTS', 'Ya existe un jugador con ese email', [
      { field: 'email', message: 'Ya está registrado' },
    ]);
  }
  if (err.type === 'entity.parse.failed') {
    return new AppError(400, 'VALIDATION_ERROR', 'El cuerpo de la petición no es JSON válido');
  }
  // Errores de Express y de express.json() por una petición mal formada (tamaño, charset, URL mal codificada).
  if (err.status >= 400 && err.status < 500) {
    return new AppError(400, 'VALIDATION_ERROR', 'La petición no es válida');
  }
  return null;
}

function notFound(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', 'El recurso no existe'));
}

function errorHandler(err, req, res, _next) {
  let appError = toAppError(err);
  if (!appError) {
    console.error(`[${req.id}]`, err);
    appError = new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
  }
  const body = { error: appError.code, message: appError.message };
  if (appError.details) body.details = appError.details;
  body.requestId = req.id;
  res.status(appError.status).json(body);
}

module.exports = { AppError, notFound, errorHandler };
