const jwt = require('jsonwebtoken');

const ISSUER = 'padelcloud-jugadores';
const JUGADOR_ID = '6751a0c2e4b0a1b2c3d4e600';

function token(claims = {}, options = {}) {
  return jwt.sign(
    { sub: JUGADOR_ID, rol: 'jugador', nombre: 'Ana López', ...claims },
    process.env.JWT_PRIVATE_KEY,
    { algorithm: 'RS256', issuer: ISSUER, expiresIn: '2h', ...options }
  );
}

module.exports = { token, ISSUER, JUGADOR_ID };
