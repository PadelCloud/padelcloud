// Pistas de un club (B4). Cada cambio se guarda y después se publica su evento pista.* (comunicacion.md §8).
const mongoose = require('mongoose');
const Club = require('../models/Club');
const Pista = require('../models/Pista');
const AppError = require('../errors/AppError');
const { invalidId } = require('../errors/common');
const { publish } = require('../events/publisher');

const EDITABLE = ['nombre', 'tipo', 'exterior', 'precioHora'];
const DUPLICATE_KEY = 11000;
// Orden del listado: «Pista 2» antes que «Pista 10».
const POR_NOMBRE = { locale: 'es', numericOrdering: true };

const notFound = () => new AppError(404, 'NOT_FOUND', 'La pista no existe');

const nameTaken = () =>
  new AppError(409, 'CONFLICT', 'Ya hay una pista con ese nombre en el club', [
    { field: 'nombre', message: 'Ya hay una pista con ese nombre en el club' },
  ]);

// El geo y el horario son del club: get() devuelve subdocumentos de Mongoose y aquí se pasan a objetos planos.
function geoOf(club) {
  const geo = club.get('geo');
  return geo ? { lat: geo.lat, lng: geo.lng } : null;
}

function horarioOf(club) {
  const horario = club.get('horario');
  return horario.map(({ dias, apertura, cierre }) => ({ dias: [...dias], apertura, cierre }));
}

function toPista(pista, club) {
  const { id, nombre, tipo, exterior, precioHora, creadoEn, actualizadoEn } = pista;
  const delClub = { geo: geoOf(club), horario: horarioOf(club) };
  return { id, clubId: String(pista.clubId), nombre, tipo, exterior, precioHora, ...delClub, creadoEn, actualizadoEn };
}

// data de pista.creada y pista.actualizada: lo que guarda Reservas en su PistaMV.
function eventData(pista, club) {
  const { id: pistaId, clubId, nombre, tipo, exterior, precioHora, geo, horario } = toPista(pista, club);
  return { pistaId, clubId, nombre, tipo, exterior, precioHora, geo, horario };
}

// El club se cargó al empezar la petición (requireClubOwner), antes de pedir el límite a SPACE. Si
// otro PUT del club cambió entre medias el geo o el horario, republishAllOfClub aún no veía esta pista:
// se publica con lo que tiene el club ahora. Si el club ya no existe, con lo que se cargó.
async function currentClub(club) {
  return (await Club.findById(club._id).select('geo horario')) ?? club;
}

const pickEditable = (input) => Object.fromEntries(EDITABLE.map((field) => [field, input[field]]));

// Valida solo los campos editables (el resto del cuerpo se ignora) antes de mirar el plan en SPACE.
// Lanza el ValidationError de Mongoose, que el manejador de errores convierte en 400.
async function validate(input) {
  const editable = pickEditable(input);
  await new Pista(editable).validate(EDITABLE);
  return editable;
}

async function findInClub(club, pistaId) {
  if (!mongoose.isObjectIdOrHexString(pistaId)) throw invalidId('pistaId');
  const pista = await Pista.findOne({ _id: pistaId, clubId: club._id });
  if (!pista) throw notFound();
  return pista;
}

// DocumentNotFoundError: otra petición ha borrado la pista entre leerla y guardarla.
async function save(pista) {
  try {
    return await pista.save();
  } catch (err) {
    if (err.code === DUPLICATE_KEY) throw nameTaken();
    if (err instanceof mongoose.Error.DocumentNotFoundError) throw notFound();
    throw err;
  }
}

async function list(club, { limit, offset }) {
  const filter = { clubId: club._id };
  const [pistas, total] = await Promise.all([
    Pista.find(filter).collation(POR_NOMBRE).sort({ nombre: 1, _id: 1 }).skip(offset).limit(limit),
    Pista.countDocuments(filter),
  ]);
  return { pistas: pistas.map((pista) => toPista(pista, club)), total };
}

async function get(club, pistaId) {
  return toPista(await findInClub(club, pistaId), club);
}

async function create(club, input) {
  const pista = await save(new Pista({ ...input, clubId: club._id }));
  const actual = await currentClub(club);
  await publish('pista.creada', eventData(pista, actual));
  return toPista(pista, actual);
}

async function replace(club, pistaId, input) {
  const pista = await findInClub(club, pistaId);
  pista.set(input);
  await save(pista);
  const actual = await currentClub(club);
  await publish('pista.actualizada', eventData(pista, actual));
  return toPista(pista, actual);
}

// false si otra petición ya la había borrado: entonces no se publica otra vez pista.eliminada.
// El evento se guarda antes de borrar: si Mongo falla entre medias, la pista sigue ahí y el reintento
// lo vuelve a publicar. Al revés, se perdería y Reservas se quedaría con la pista y sus reservas.
// Con dos borrados a la vez sale dos veces, y Reservas admite un pista.eliminada repetido.
async function deleteAndPublish(pista) {
  await publish('pista.eliminada', { pistaId: pista.id, clubId: String(pista.clubId) });
  const { deletedCount } = await Pista.deleteOne({ _id: pista._id });
  return deletedCount > 0;
}

async function remove(club, pistaId) {
  if (!(await deleteAndPublish(await findInClub(club, pistaId)))) throw notFound();
}

const countByClub = (clubId) => Pista.countDocuments({ clubId });

const pistasOf = (club) => Pista.find({ clubId: club._id }).sort({ _id: 1 });

// Baja del club (A7): un pista.eliminada por pista, todos antes del club.eliminado que publica después.
async function deleteAllOfClub(club) {
  for (const pista of await pistasOf(club)) await deleteAndPublish(pista);
}

// Cambio de dirección del club (A4/A5): sin esto, la PistaMV de Reservas se queda con el geo viejo
// y el job de lluvia consulta el tiempo en otro sitio.
async function republishAllOfClub(club) {
  for (const pista of await pistasOf(club)) await publish('pista.actualizada', eventData(pista, club));
}

const SIN_PISTAS = { total: 0, exteriores: 0, precioDesde: null };

// resumenPistas de las respuestas de club (decisión del 2026-12-06): una sola consulta para todos los
// clubes de un listado. Devuelve { [clubId]: { total, exteriores, precioDesde } }, con ceros si no tiene.
async function resumenPistas(clubIds) {
  const ids = clubIds.map((id) => new mongoose.Types.ObjectId(String(id)));
  const grupos = await Pista.aggregate([
    { $match: { clubId: { $in: ids } } },
    {
      $group: {
        _id: '$clubId',
        total: { $sum: 1 },
        exteriores: { $sum: { $cond: ['$exterior', 1, 0] } },
        precioDesde: { $min: '$precioHora' },
      },
    },
  ]);
  const resumen = Object.fromEntries(ids.map((id) => [String(id), { ...SIN_PISTAS }]));
  for (const { _id, ...datos } of grupos) resumen[String(_id)] = datos;
  return resumen;
}

module.exports = {
  validate,
  list,
  get,
  create,
  replace,
  remove,
  countByClub,
  deleteAllOfClub,
  republishAllOfClub,
  resumenPistas,
};
