const Jugador = require('../models/jugador');
const { hashPassword, verifyPassword } = require('./password');
const { signToken } = require('./token');

const DUMMY_HASH = hashPassword('padelcloud-dummy-password');

async function login(email, password) {
  const jugador = await Jugador.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash');
  const valid = await verifyPassword(password, jugador?.passwordHash ?? (await DUMMY_HASH));
  if (!jugador || !valid) return null;
  return tokenFor(jugador);
}

async function refresh(id) {
  const jugador = await Jugador.findById(id);
  return jugador && tokenFor(jugador);
}

function tokenFor(jugador) {
  return signToken({ id: jugador.id, rol: jugador.rol, clubId: jugador.clubId, nombre: jugador.nombre });
}

module.exports = { login, refresh };
