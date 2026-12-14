const { Types } = require('mongoose');
const jwt = require('jsonwebtoken');

const ISSUER = 'padelcloud-jugadores';
const newId = () => new Types.ObjectId().toString();

/** Firma un token como lo haría Jugadores, con la clave privada de tests/setup.js. */
function firmar(claims, { expiresIn = '2h', issuer = ISSUER, key = process.env.JWT_TEST_PRIVATE_KEY, algorithm = 'RS256' } = {}) {
  return jwt.sign(claims, key, { algorithm, expiresIn, issuer });
}

const tokenJugador = (id = newId()) => firmar({ sub: id, rol: 'jugador', nombre: 'Ana López' });
const tokenAdmin = (clubId = newId(), id = newId()) => firmar({ sub: id, rol: 'admin_club', clubId, nombre: 'Admin Club' });

module.exports = { firmar, tokenJugador, tokenAdmin, newId };
