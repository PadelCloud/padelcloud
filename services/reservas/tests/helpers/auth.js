// Tokens para los tests, firmados como lo haría Jugadores con la clave privada del par
// que genera tests/setup.js (la pública es la que tiene el servicio en JWT_PUBLIC_KEY).
const { generateKeyPairSync } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { ISSUER } = require('../../src/middlewares/auth');

const privateKey = process.env.TEST_JWT_PRIVATE_KEY;

// Otro par cualquiera, para probar tokens firmados con una clave que no es la de Jugadores.
const newKeyPair = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

const USERS = {
  jugador: { sub: '6751a0c2e4b0a1b2c3d4e600', rol: 'jugador', nombre: 'Lucía' },
  admin_club: {
    sub: '6751a0c2e4b0a1b2c3d4e601',
    rol: 'admin_club',
    clubId: '6751a0c2e4b0a1b2c3d4e5f6',
    nombre: 'Carmen',
  },
};

// tokenFor('jugador'), tokenFor('admin_club', { sub: '…' }) o con opciones de jwt.sign
// para provocar errores: { expiresIn: -1 }, { issuer: 'otro' }…
// { key } permite firmar con otra clave privada.
function tokenFor(rol = 'jugador', claims = {}, { key = privateKey, ...options } = {}) {
  return jwt.sign({ ...USERS[rol], ...claims }, key, {
    algorithm: 'RS256',
    expiresIn: '2h',
    issuer: ISSUER,
    ...options,
  });
}

module.exports = { newKeyPair, tokenFor, USERS };
