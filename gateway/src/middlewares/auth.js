const jwt = require('jsonwebtoken');
const config = require('../config');
const { AppError } = require('./errors');

const ISSUER = 'padelcloud-jugadores';

// Rutas públicas de comunicacion.md §5. El resto de /api/v1 exige JWT.
const PUBLIC_ROUTES = [
  ['POST', /^\/api\/v1\/auth\/login$/],
  ['POST', /^\/api\/v1\/jugadores$/],
  ['GET', /^\/api\/v1\/clubes$/],
  ['GET', /^\/api\/v1\/clubes\/[^/]+$/],
  ['GET', /^\/api\/v1\/clubes\/[^/]+\/pistas$/],
  ['GET', /^\/api\/v1\/ranking$/],
  ['GET', /^\/api\/v1\/docs(\/|$)/],
];

function isPublic(req) {
  return PUBLIC_ROUTES.some(([method, path]) => method === req.method && path.test(req.path));
}

function auth(req, res, next) {
  if (!req.path.startsWith('/api/v1') || isPublic(req)) return next();
  const [scheme, token] = (req.get('Authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Falta el token de acceso'));
  }
  try {
    req.user = jwt.verify(token, config.jwtPublicKey, { algorithms: ['RS256'], issuer: ISSUER });
    return next();
  } catch {
    return next(new AppError(401, 'UNAUTHORIZED', 'El token no es válido o ha caducado'));
  }
}

module.exports = { auth };
