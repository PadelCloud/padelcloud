const { Error: MongooseError } = require('mongoose');
const AppError = require('../errors/AppError');

const validationError = (details) => new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', details);

// Cada traductor reconoce un tipo de error y lo convierte en AppError; si no es el suyo, devuelve undefined.
const translators = [
  (err) => (err instanceof AppError ? err : undefined),
  (err) => {
    if (!(err instanceof MongooseError.ValidationError)) return undefined;
    // La clave es la ruta completa (`partidos.0.fin`): en una lista, `e.path` solo daría `fin`.
    const details = Object.entries(err.errors).map(([field, e]) => ({ field, message: e.message }));
    return validationError(details);
  },
  (err) => {
    if (!(err instanceof MongooseError.CastError)) return undefined;
    if (err.kind === 'ObjectId') {
      return new AppError(400, 'INVALID_ID', 'El identificador no tiene un formato válido', [
        { field: err.path, message: 'Debe ser un ObjectId' },
      ]);
    }
    return validationError([{ field: err.path, message: 'No tiene un formato válido' }]);
  },
  (err) =>
    err instanceof MongooseError.VersionError
      ? new AppError(409, 'CONFLICT', 'Otra petición ha cambiado el recurso a la vez, vuelve a intentarlo')
      : undefined,
  (err) => (err.code === 11000 ? new AppError(409, 'CONFLICT', 'El recurso ya existe') : undefined),
  (err) => (err.type === 'entity.parse.failed' ? validationError([{ field: 'body', message: 'No es JSON válido' }]) : undefined),
];

function toAppError(err) {
  for (const translate of translators) {
    const appError = translate(err);
    if (appError) return appError;
  }
  return undefined;
}

function notFound(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', 'El recurso no existe'));
}

/** Respuesta de error con el formato de comunicacion.md §4. Nunca devuelve trazas ni mensajes internos. */
function errorHandler(err, req, res, _next) {
  let appError = toAppError(err);
  if (!appError) {
    console.error(`[${req.id}] Error no previsto:`, err);
    appError = new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
  }
  const { status, code, message, details } = appError;
  res.status(status).json({ error: code, message, ...(details && { details }), requestId: req.id });
}

module.exports = { notFound, errorHandler };
