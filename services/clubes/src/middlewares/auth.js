const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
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
  if (!mongoose.isObjectIdOrHexString(sub) || !ROLES.includes(rol)) throw unauthorized('El token no es válido');
  return { id: sub, rol, clubId, nombre };
}

// Valida el JWT de Jugadores aunque la petición venga del gateway y deja el usuario en req.user.
function authenticate(req, res, next) {
  req.user = toUser(verifyToken(bearerToken(req)));
  next();
}

function assertRole(user, role) {
  if (user.rol !== role) throw forbidden('No tienes permiso para esta operación');
}

function requireRole(role) {
  return (req, res, next) => {
    assertRole(req.user, role);
    next();
  };
}

// Solo el admin_club gestiona su club (comunicacion.md §5): incluye el rol para que las rutas no
// tengan que encadenar requireRole. El dueño se comprueba con adminId y no con el clubId del
// token, que no aparece hasta el siguiente login tras crear el club. Deja el club en req.club.
async function requireClubOwner(req, res, next) {
  assertRole(req.user, 'admin_club');
  const club = await clubesService.findById(req.params.id);
  if (String(club.adminId) !== req.user.id) throw forbidden('El club no es tuyo');
  req.club = club;
  next();
}

module.exports = { authenticate, requireRole, requireClubOwner };
