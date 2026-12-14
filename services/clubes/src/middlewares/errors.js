function notFound(req, res, next) {
  next();
}

function errorHandler(err, req, res, _next) {
  res.status(500).end();
}

module.exports = { notFound, errorHandler };
