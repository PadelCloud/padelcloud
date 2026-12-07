class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function notFound(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', 'El recurso no existe'));
}

function errorHandler(err, req, res, _next) {
  let appError = err instanceof AppError ? err : null;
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
