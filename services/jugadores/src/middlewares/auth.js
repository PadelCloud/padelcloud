const { verifyToken } = require('../services/token');
const { AppError } = require('./errors');

function requireAuth(req, res, next) {
  const [scheme, token] = (req.get('Authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Falta el token de acceso'));
  }
  try {
    const { sub, rol, clubId, nombre } = verifyToken(token);
    req.user = { id: sub, rol, clubId, nombre };
    return next();
  } catch {
    return next(new AppError(401, 'UNAUTHORIZED', 'El token no es válido o ha caducado'));
  }
}

module.exports = { requireAuth };
