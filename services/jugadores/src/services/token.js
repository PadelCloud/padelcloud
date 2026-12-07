const jwt = require('jsonwebtoken');
const config = require('../config');

const ISSUER = 'padelcloud-jugadores';
const EXPIRES_IN = '2h';

function signToken({ id, rol, clubId, nombre }) {
  const claims = { sub: String(id), rol, nombre };
  if (rol === 'admin_club' && clubId) claims.clubId = String(clubId);
  return jwt.sign(claims, config.jwtPrivateKey, { algorithm: 'RS256', expiresIn: EXPIRES_IN, issuer: ISSUER });
}

function verifyToken(token) {
  return jwt.verify(token, config.jwtPublicKey, { algorithms: ['RS256'], issuer: ISSUER });
}

module.exports = { ISSUER, signToken, verifyToken };
