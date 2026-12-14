const { generateKeyPairSync } = require('node:crypto');
const jwt = require('jsonwebtoken');

// Par de claves propio de los tests: no dependemos de las claves de desarrollo de Jugadores.
const PEM = { type: 'spki', format: 'pem' };
const PRIVATE_PEM = { type: 'pkcs8', format: 'pem' };

function newKeyPair() {
  return generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: PEM, privateKeyEncoding: PRIVATE_PEM });
}

const { publicKey, privateKey } = newKeyPair();

const ISSUER = 'padelcloud-jugadores';
const JUGADOR_ID = '6751a0c2e4b0a1b2c3d4e601';
const ADMIN_ID = '6751a0c2e4b0a1b2c3d4e600';

// Firma como Jugadores (comunicacion.md §5). `options` permite los casos negativos.
function signToken(payload, { key = privateKey, algorithm = 'RS256', issuer = ISSUER, expiresIn = '2h' } = {}) {
  return jwt.sign(payload, key, { algorithm, issuer, expiresIn });
}

const tokenJugador = ({ sub = JUGADOR_ID, nombre = 'Luis Gómez' } = {}) => signToken({ sub, rol: 'jugador', nombre });

// `clubId` no aparece en el token hasta el siguiente login tras crear el club.
function tokenAdmin({ sub = ADMIN_ID, clubId, nombre = 'Ana López' } = {}) {
  const payload = { sub, rol: 'admin_club', nombre };
  if (clubId) payload.clubId = clubId;
  return signToken(payload);
}

const bearer = (token) => `Bearer ${token}`;

module.exports = { publicKey, newKeyPair, signToken, tokenJugador, tokenAdmin, bearer, JUGADOR_ID, ADMIN_ID };
