const jwt = require('jsonwebtoken');
const AppError = require('../errors/AppError');
const { getConfig } = require('../config');
const clubesService = require('../services/clubes');

// Contrato del token: comunicacion.md §5.
const ISSUER = 'padelcloud-jugadores';
const ROLES = ['jugador', 'admin_club'];
const BEARER = /^Bearer (\S+)$/;

const unauthorized = (message) => new AppError(401, 'UNAUTHORIZED', message);
const forbidden = (message) => new AppError(403, 'FORBIDDEN', message);

function bearerToken(req) {
  const match = BEARER.exec(req.get('Authorization') || '');
  if (!match) throw unauthorized('Falta el token de acceso');
  return match[1];
}

function verifyToken(token) {
  try {
    return jwt.verify(token, getConfig().jwt.publicKey, { algorithms: ['RS256'], issuer: ISSUER });
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) throw unauthorized('El token ha caducado, vuelve a iniciar sesión');
    if (err instanceof jwt.JsonWebTokenError) throw unauthorized('El token no es válido');
    throw err;
  }
}

function toUser({ sub, rol, clubId, nombre }) {
  if (!sub || !ROLES.includes(rol)) throw unauthorized('El token no es válido');
  return { id: sub, rol, clubId, nombre };
}

// Valida el JWT de Jugadores aunque la petición venga del gateway y deja el usuario en req.user.
function authenticate(req, res, next) {
  req.user = toUser(verifyToken(bearerToken(req)));
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (req.user.rol !== role) throw forbidden('No tienes permiso para esta operación');
    next();
  };
}

// El dueño se comprueba con adminId y no con el clubId del token, que no aparece hasta el
// siguiente login tras crear el club. Deja el club en req.club para no volver a leerlo.
async function requireClubOwner(req, res, next) {
  const club = await clubesService.findById(req.params.id);
  if (String(club.adminId) !== req.user.id) throw forbidden('El club no es tuyo');
  req.club = club;
  next();
}

module.exports = { authenticate, requireRole, requireClubOwner };
