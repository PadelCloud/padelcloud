const Jugador = require('../models/jugador');
const { hashPassword } = require('./password');

const MIN_PASSWORD = 8;
const EDITABLE = {
  jugador: ['nombre', 'email', 'nivel', 'posicion', 'ciudad', 'disponibilidad'],
  admin_club: ['nombre', 'email'],
};
const CIUDAD_COLLATION = { locale: 'es', strength: 1 };

const pick = (data, fields) =>
  Object.fromEntries(fields.filter((field) => data?.[field] !== undefined).map((field) => [field, data[field]]));

const editableFor = (rol) => (Object.hasOwn(EDITABLE, rol) ? EDITABLE[rol] : EDITABLE.jugador);

const DEFAULTS = pick(new Jugador().toObject(), EDITABLE.jugador);

async function setPassword(jugador, password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    jugador.invalidate('password', `Debe tener al menos ${MIN_PASSWORD} caracteres`);
    return;
  }
  jugador.passwordHash = await hashPassword(password);
}

async function create(data) {
  const jugador = new Jugador(pick(data, [...editableFor(data?.rol), 'rol']));
  await setPassword(jugador, data?.password);
  return jugador.save();
}

async function list({ nivel, ciudad, limit, offset }) {
  const filter = { ...pick({ nivel, ciudad }, ['nivel', 'ciudad']), rol: 'jugador' };
  const [items, total] = await Promise.all([
    Jugador.find(filter).collation(CIUDAD_COLLATION).sort({ nombre: 1, _id: 1 }).skip(offset).limit(limit),
    Jugador.countDocuments(filter).collation(CIUDAD_COLLATION),
  ]);
  return { items, total };
}

function findById(id) {
  return Jugador.findById(id);
}

async function update(id, data) {
  const jugador = await Jugador.findById(id);
  if (!jugador) return null;
  for (const field of editableFor(jugador.rol)) jugador.set(field, data?.[field] ?? DEFAULTS[field]);
  if (data?.password !== undefined) await setPassword(jugador, data.password);
  return jugador.save();
}

async function remove(id) {
  const { deletedCount } = await Jugador.deleteOne({ _id: id });
  return deletedCount === 1;
}

module.exports = { create, list, findById, update, remove };
