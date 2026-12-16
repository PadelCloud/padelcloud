const Club = require('../models/Club');
const AppError = require('../errors/AppError');
const geocoding = require('../clients/geocoding');

// Lo único que el admin puede fijar; el resto (adminId, geo, fotos, fechas) lo pone el servidor.
const EDITABLE = ['nombre', 'direccion', 'horario'];
const DUPLICATE_KEY = 11000;

const conflict = () => new AppError(409, 'CONFLICT', 'Ya administras un club');

// Un id mal formado lanza CastError, que el manejador de errores convierte en 400 INVALID_ID.
async function findById(id) {
  const club = await Club.findById(id);
  if (!club) throw new AppError(404, 'NOT_FOUND', 'El club no existe');
  return club;
}

// Un campo que no llega se queda vacío y falla la validación: PUT reemplaza, no mezcla.
function setEditable(club, datos) {
  EDITABLE.forEach((field) => club.set(field, datos[field]));
}

// Se valida antes de geocodificar para no gastar llamadas a Google Maps con datos que no valen.
async function locate(club, { requestId }) {
  await club.validate({ pathsToSkip: ['geo'] });
  club.geo = await geocoding.geocode(club.direccion, { requestId });
}

async function save(club) {
  try {
    return await club.save();
  } catch (err) {
    if (err.code === DUPLICATE_KEY) throw conflict();
    throw err;
  }
}

async function create(adminId, datos, options = {}) {
  if (await Club.exists({ adminId })) throw conflict();
  const club = new Club({ adminId });
  setEditable(club, datos);
  await locate(club, options);
  return save(club);
}

async function replace(club, datos, options = {}) {
  setEditable(club, datos);
  if (club.isModified('direccion')) await locate(club, options);
  return save(club);
}

async function remove(club) {
  await club.deleteOne();
}

module.exports = { findById, create, replace, remove };
