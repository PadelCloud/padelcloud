const Club = require('../models/Club');
const AppError = require('../errors/AppError');
const geocoding = require('../clients/geocoding');
const space = require('../clients/space');
const s3 = require('../clients/s3');
const pistasService = require('./pistas');
const { publish } = require('../events/publisher');
const { invalidateClubesCache } = require('../cache/clubes');
const { metrics } = require('../metrics');

// Lo único que el admin puede fijar; el resto (adminId, geo, fotos, fechas) lo pone el servidor.
const EDITABLE = ['nombre', 'direccion', 'horario'];
const DUPLICATE_KEY = 11000;
// Todo club nace en Básico (pricing.md §5); el cambio de plan va por /suscripcion.
const PLAN_INICIAL = 'basico';

const { VersionError } = require('mongoose').Error;

const conflict = () => new AppError(409, 'CONFLICT', 'Ya administras un club');
const notFound = () => new AppError(404, 'NOT_FOUND', 'El club no existe');

// Un id mal formado lanza CastError, que el manejador de errores convierte en 400 INVALID_ID.
async function findById(id) {
  const club = await Club.findById(id);
  if (!club) throw notFound();
  return club;
}

// Un campo que no llega se queda vacío y falla la validación: PUT reemplaza, no mezcla.
function setEditable(club, datos) {
  EDITABLE.forEach((field) => club.set(field, datos[field]));
}

// Se valida antes de geocodificar para no gastar búsquedas de geocoding con datos que no valen.
async function locate(club, { requestId }) {
  await club.validate({ pathsToSkip: ['geo'] });
  club.geo = await geocoding.geocode(club.direccion, { requestId });
}

const editConflict = () => new AppError(409, 'CONFLICT', 'El club ha cambiado mientras lo editabas, vuelve a cargarlo');

// Errores de guardar que no son del servidor: otro club del mismo admin, o el club ha cambiado
// (otra edición) o se ha borrado desde que se cargó. Mongoose da VersionError en los dos casos.
async function saveError(club, err) {
  if (err.code === DUPLICATE_KEY) return conflict();
  if (err instanceof VersionError) return (await Club.exists({ _id: club._id })) ? editConflict() : notFound();
  return err;
}

async function save(club) {
  try {
    return await club.save();
  } catch (err) {
    throw await saveError(club, err);
  }
}

// Si el borrado también falla, se registra y se responde con el error de SPACE, que es el que explica el fallo.
async function discard(club, requestId) {
  try {
    await Club.deleteOne({ _id: club._id });
  } catch (err) {
    console.error(`[${requestId ?? '-'}] No se pudo borrar el club ${club.id}, que se ha quedado sin contrato: ${err.message}`);
  }
}

// Un club no existe sin contrato: si SPACE falla, se borra el club recién guardado y sube el error.
async function createContract(club, { requestId }) {
  try {
    await space.createContract(club.id, { plan: PLAN_INICIAL, nombre: club.nombre }, { requestId });
  } catch (err) {
    await discard(club, requestId);
    throw err;
  }
}

// Orden de comunicacion.md §10: geocoding → guardar → contrato en SPACE → club.creado.
async function create(adminId, datos, options = {}) {
  if (await Club.exists({ adminId })) throw conflict();
  const club = new Club({ adminId });
  setEditable(club, datos);
  await locate(club, options);
  await save(club);
  await createContract(club, options);
  invalidateClubesCache();
  metrics.clubesCreados.inc(); // antes del evento: si falla guardarlo, el club ya existe
  await publish('club.creado', { clubId: club.id, adminId: String(club.adminId), nombre: club.nombre });
  return club;
}

const coordinates = ({ lat, lng }) => ({ lat, lng });
const sameCoordinates = (a, b) => a.lat === b.lat && a.lng === b.lng;

// Si cambian las coordenadas, las pistas se vuelven a publicar con el geo nuevo: si no, la PistaMV de
// Reservas se queda con el viejo y el job de lluvia consulta el tiempo en otro sitio.
async function replace(club, datos, options = {}) {
  const geoAntes = coordinates(club.geo);
  setEditable(club, datos);
  if (club.isModified('direccion')) await locate(club, options);
  const saved = await save(club);
  invalidateClubesCache();
  if (!sameCoordinates(geoAntes, saved.geo)) await pistasService.republishAllOfClub(saved);
  return saved;
}

// Borra por id y no con club.deleteOne(), que no avisa si otra petición ya lo ha borrado: así el
// segundo de dos DELETE a la vez da 404 y no repite club.eliminado.
async function deleteClub(club) {
  const { deletedCount } = await Club.deleteOne({ _id: club._id });
  if (deletedCount === 0) throw notFound();
}

// El club se borra el último: si falla R2, SPACE o Mongo a mitad, el club sigue ahí y la baja se puede
// repetir (deleteAllFromClub, deleteContract y deleteAllOfClub no repiten lo hecho). Las fotos van
// primero: con R2 caído no se toca nada, y el club no se queda sin contrato en SPACE mientras tanto.
// club.eliminado sale después de todos los pista.eliminada (comunicacion.md §8).
async function remove(club, options = {}) {
  await s3.deleteAllFromClub(club.id, options);
  await space.deleteContract(club.id, options);
  await pistasService.deleteAllOfClub(club);
  await deleteClub(club);
  invalidateClubesCache();
  metrics.clubesEliminados.inc();
  await publish('club.eliminado', { clubId: club.id, adminId: String(club.adminId) });
}

// Leer un club no depende de SPACE: si falla, el club sale sin plan y sin destacar, que no regala
// nada del plan. El cliente ya ha dejado el motivo en el log. Un error que no es suyo sí sube.
async function orNull(spaceCall) {
  try {
    return await spaceCall;
  } catch (err) {
    if (err instanceof AppError) return null;
    throw err;
  }
}

// { plan, destacado } según SPACE; cada uno es null si su consulta falló (el listado no lo guarda en caché).
async function fetchPlan(clubId, options) {
  const [contract, destacado] = await Promise.all([
    orNull(space.getContract(clubId, options)),
    orNull(space.evaluateFeature(clubId, 'destacadoCercania', options)),
  ]);
  return { plan: contract?.plan ?? null, destacado: destacado?.allowed ?? null };
}

const isCompletePlan = ({ plan, destacado }) => plan !== null && destacado !== null;

// El club tal como sale por la API (decisión del 2026-12-06 en docs/clubes/README.md). Sin plan, no destaca.
function shape(club, { plan, destacado }, resumenPistas) {
  return { ...club.toJSON(), plan, destacado: destacado === true, resumenPistas };
}

async function resumenPistasOf(clubId) {
  return (await pistasService.resumenPistas([clubId]))[clubId];
}

async function toResponse(club, { requestId } = {}) {
  const [plan, resumenPistas] = await Promise.all([fetchPlan(club.id, { requestId }), resumenPistasOf(club.id)]);
  return shape(club, plan, resumenPistas);
}

module.exports = { findById, create, replace, remove, toResponse, fetchPlan, isCompletePlan, shape };
