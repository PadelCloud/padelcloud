// Error "esperado" de la aplicación: lleva el código HTTP y el código del catálogo
// (comunicacion.md §4). El middleware de errores lo convierte en la respuesta JSON.
class AppError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

module.exports = { AppError };
