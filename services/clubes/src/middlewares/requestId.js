const { randomUUID } = require('node:crypto');

function logOnFinish(req, res) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number((process.hrtime.bigint() - start) / 1_000_000n);
    console.info(`[${req.id}] ${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms`);
  });
}

// Usa el X-Request-Id que pone el gateway o genera uno, y lo devuelve en la respuesta.
function requestId(req, res, next) {
  req.id = req.get('X-Request-Id') || randomUUID();
  res.set('X-Request-Id', req.id);
  logOnFinish(req, res);
  next();
}

module.exports = requestId;
