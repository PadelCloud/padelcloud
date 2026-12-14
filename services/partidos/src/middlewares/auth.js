const jwt = require('jsonwebtoken');
const { isValidObjectId } = require('mongoose');
const config = require('../config');
const AppError = require('../errors/AppError');

const ROLES = ['jugador', 'admin_club'];

const unauthorized = (message) => new AppError(401, 'UNAUTHORIZED', message);

/** Saca el token de `Authorization: Bearer <token>` (el esquema no distingue mayúsculas); undefined si no viene. */
function bearerToken(req) {
  const [scheme, token] = (req.get('Authorization') || '').split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}

/** Valida firma RS256, emisor y caducidad (comunicacion.md §5). Lanza AppError 401 si algo falla. */
function verify(token) {
  try {
    return jwt.verify(token, config.jwt.publicKey, { algorithms: ['RS256'], issuer: config.jwt.issuer });
  } catch (err) {
    throw unauthorized(err.name === 'TokenExpiredError' ? 'El token ha caducado' : 'El token no es válido');
  }
}

/** Comprueba que los claims tienen la forma del contrato y los convierte en el usuario de la petición. */
function toUser(claims) {
  const { sub, rol, clubId, nombre } = claims;
  if (!isValidObjectId(sub) || !ROLES.includes(rol)) throw unauthorized('El token no es válido');
  const esAdmin = rol === 'admin_club';
  // Un admin_club sin club todavía (antes de club.creado) no trae clubId: se queda en null.
  return { id: sub, rol, clubId: esAdmin && isValidObjectId(clubId) ? clubId : null, nombre };
}

/**
 * Exige un JWT válido y deja en `req.user` quién llama: `{ id, rol, clubId, nombre }`.
 * Cada servicio vuelve a validar el token aunque ya lo haya hecho el gateway (comunicacion.md §5).
 * Los AppError que se lanzan aquí los recoge Express y los pasa al manejador de errores.
 */
function authenticate(req, res, next) {
  const token = bearerToken(req);
  if (!token) throw unauthorized('Falta el token de acceso');
  req.user = toUser(verify(token));
  next();
}

/** Solo deja pasar a los roles indicados (403 FORBIDDEN). Va después de `authenticate`. */
function requireRol(...roles) {
  return (req, res, next) => {
    if (roles.includes(req.user?.rol)) return next();
    return next(new AppError(403, 'FORBIDDEN', 'No tienes permiso para esta operación'));
  };
}

module.exports = { authenticate, requireRol, ROLES };
