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

/** 503 que dice qué dependencia ha fallado; la causa solo va al log. */
const noDisponible = (dependency, message, cause) =>
  Object.assign(new AppError(503, 'SERVICE_UNAVAILABLE', message, [{ field: 'dependency', message: dependency }]), { cause });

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
    return noDisponible('mongo', 'El ranking no está disponible, inténtalo más tarde', err);
  }
  return undefined;
}

module.exports = { AppError, validationError, noDisponible, toAppError };
