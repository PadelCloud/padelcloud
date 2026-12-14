// Error de negocio con el formato común (comunicacion.md §4). Lo lanzan servicios y
// middlewares; el manejador de errores lo convierte en la respuesta HTTP.
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

module.exports = AppError;
