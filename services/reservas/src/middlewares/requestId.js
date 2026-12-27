// Trazabilidad: reutiliza el X-Request-Id que pone el gateway o genera uno nuevo.
const { randomUUID } = require('node:crypto');

function requestId(req, res, next) {
  req.id = req.get('X-Request-Id') || randomUUID();
  res.set('X-Request-Id', req.id);
  next();
}

module.exports = { requestId };
