// Autenticación con JWT RS256 (comunicacion.md §5). El token lo firma Jugadores con su
// clave privada y aquí se comprueba con la pública: sin llamar a ningún otro servicio.
// No nos fiamos de que la petición venga del gateway: cada servicio valida el token.
const jwt = require('jsonwebtoken');
const config = require('../config');
const { AppError } = require('../errors/AppError');

const ISSUER = 'padelcloud-jugadores';
const ROLES = ['jugador', 'admin_club'];

// Saca el token de "Authorization: Bearer <token>"; null si no viene o no tiene ese formato.
function extractToken(req) {
  const [scheme, token] = (req.get('Authorization') || '').split(' ');
  return scheme === 'Bearer' && token ? token : null;
}

// Comprueba firma, caducidad y emisor, y que los claims tengan lo que necesitamos.
function verify(token) {
  const claims = jwt.verify(token, config.jwtPublicKey, { algorithms: ['RS256'], issuer: ISSUER });
  if (!claims.sub || !ROLES.includes(claims.rol)) {
    throw new Error('Claims incompletos');
  }
  return claims;
}

// Middleware: si el token es válido deja en req.user quién hace la petición
// { id, rol, clubId, nombre } (clubId solo para admin_club); si no, 401.
function authenticate(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Falta el token de acceso'));
  }
  try {
    const { sub, rol, clubId, nombre } = verify(token);
    req.user = { id: sub, rol, clubId, nombre };
    return next();
  } catch {
    return next(new AppError(401, 'UNAUTHORIZED', 'El token no es válido o ha caducado'));
  }
}

module.exports = { authenticate, ISSUER };
