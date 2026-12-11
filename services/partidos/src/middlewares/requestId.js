const { randomUUID } = require('node:crypto');

const HEADER = 'X-Request-Id';
const logRequests = process.env.NODE_ENV !== 'test';

function logOnFinish(req, res) {
  res.on('finish', () => {
    console.log(`[${req.id}] ${req.method} ${req.originalUrl} → ${res.statusCode}`);
  });
}

/** Reutiliza el X-Request-Id que llega (del gateway) o genera uno, y lo devuelve en la respuesta. */
function requestId(req, res, next) {
  req.id = req.get(HEADER) || randomUUID();
  res.set(HEADER, req.id);
  if (logRequests) logOnFinish(req, res);
  next();
}

module.exports = requestId;
