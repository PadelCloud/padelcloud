/** Error con el código HTTP y el código `error` de comunicacion.md §4. */
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const validationError = (details) => new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', details);

// Errores del driver que significan «Mongo no responde»: la Lambda contesta 503 y Partidos reintenta más tarde.
const MONGO_CAIDO = new Set([
  'MongooseServerSelectionError',
  'MongoServerSelectionError',
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoNotConnectedError',
]);

/** Traduce cualquier error a AppError; `undefined` si no es previsto (→ 500). */
function toAppError(err) {
  if (err instanceof AppError) return err;
  if (MONGO_CAIDO.has(err.name)) {
    return new AppError(503, 'SERVICE_UNAVAILABLE', 'El ranking no está disponible, inténtalo más tarde', [
      { field: 'dependency', message: 'mongo' },
    ]);
  }
  return undefined;
}

module.exports = { AppError, validationError, toAppError };
