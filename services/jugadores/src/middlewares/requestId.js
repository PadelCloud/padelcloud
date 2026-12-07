const { randomUUID } = require('node:crypto');

function requestId(req, res, next) {
  req.id = req.get('X-Request-Id') || randomUUID();
  res.set('X-Request-Id', req.id);
  if (process.env.NODE_ENV !== 'test') {
    res.on('finish', () => console.log(`[${req.id}] ${req.method} ${req.originalUrl} ${res.statusCode}`));
  }
  next();
}

module.exports = requestId;
