const mongoose = require('mongoose');
const Jugador = require('../models/jugador');
const { publisher } = require('../events/publisher');
const { AppError } = require('../middlewares/errors');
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

const datosEvento = ({ id, nombre, nivel, elo, ciudad }) => ({ jugadorId: id, nombre, nivel, elo, ciudad });

// Solo las cuentas jugador generan eventos (los admin_club no tienen datos de juego). Sin await: no retrasa la respuesta.
function notify(type, jugador, data = datosEvento(jugador)) {
  if (jugador.rol === 'jugador') void publisher.publish(type, data);
  return jugador;
}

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
  return notify('jugador.creado', await jugador.save());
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
  return notify('jugador.actualizado', await jugador.save());
}

async function remove(id) {
  // El filtro por clubId va en el propio borrado: el club se puede asignar justo entre medias.
  const jugador = await Jugador.findOneAndDelete({ _id: id, clubId: null });
  if (jugador) {
    notify('jugador.eliminado', jugador, { jugadorId: jugador.id });
    return true;
  }
  if (await Jugador.exists({ _id: id })) {
    throw new AppError(409, 'CONFLICT', 'Da de baja tu club antes de borrar la cuenta');
  }
  return false;
}

function asignarClub({ adminId, clubId }) {
  return Jugador.updateOne({ _id: adminId, rol: 'admin_club' }, { clubId });
}

// Solo si sigue siendo el admin de ese club: un club.eliminado atrasado no borra el club nuevo.
function quitarClub({ adminId, clubId }) {
  return Jugador.updateOne({ _id: adminId, rol: 'admin_club', clubId }, { clubId: null });
}

// Ignora los ELO de un evento más antiguo que el último aplicado a ese jugador.
async function actualizarElos({ elos = [] }, occurredAt) {
  const fecha = new Date(occurredAt);
  const ops = elos
    .filter(({ jugadorId, elo }) => mongoose.isValidObjectId(jugadorId) && Number.isFinite(elo))
    .map(({ jugadorId, elo }) => ({
      updateOne: {
        filter: { _id: jugadorId, rol: 'jugador', $or: [{ eloActualizadoEn: null }, { eloActualizadoEn: { $lt: fecha } }] },
        update: { $set: { elo, eloActualizadoEn: fecha } },
      },
    }));
  if (ops.length) await Jugador.bulkWrite(ops);
}

module.exports = { create, list, findById, update, remove, asignarClub, quitarClub, actualizarElos };
