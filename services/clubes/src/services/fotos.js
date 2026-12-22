// Fotos de un club en Cloudflare R2 (B8). El alta solo firma la URL de subida y apunta la foto en el club; el
// navegador sube el fichero directamente a R2 con esa URL (docs/clubes/README.md, decisión del 2026-12-17).
const mongoose = require('mongoose');
const Club = require('../models/Club');
const AppError = require('../errors/AppError');
const { validationError, invalidId } = require('../errors/common');
const s3 = require('../clients/s3');
const { invalidateClubesCache } = require('../cache/clubes');

// Tipo admitido → extensión del objeto en R2.
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_NOMBRE = 200;

const notFound = () => new AppError(404, 'NOT_FOUND', 'La foto no existe');
const clubNotFound = () => new AppError(404, 'NOT_FOUND', 'El club no existe');

function contentTypeProblem(contentType) {
  if (contentType === undefined) return 'Es obligatorio';
  if (!Object.hasOwn(EXTENSIONS, contentType)) return `Solo se admiten ${Object.keys(EXTENSIONS).join(', ')}`;
  return null;
}

function tamanoProblem(tamano) {
  if (tamano === undefined) return 'Es obligatorio';
  if (!Number.isInteger(tamano) || tamano < 1) return 'Debe ser un número entero de bytes mayor que 0';
  if (tamano > MAX_BYTES) return `La foto no puede pasar de ${MAX_BYTES / (1024 * 1024)} MB`;
  return null;
}

function nombreProblem(nombre) {
  if (nombre === undefined) return null;
  if (typeof nombre !== 'string') return 'Debe ser un texto';
  if (nombre.trim().length > MAX_NOMBRE) return `Máximo ${MAX_NOMBRE} caracteres`;
  return null;
}

// Antes del límite del plan: un cuerpo inválido no gasta una llamada a SPACE.
function validate({ contentType, tamano, nombre }) {
  const problems = { contentType: contentTypeProblem(contentType), tamano: tamanoProblem(tamano), nombre: nombreProblem(nombre) };
  const details = Object.entries(problems)
    .filter(([, message]) => message)
    .map(([field, message]) => ({ field, message }));
  if (details.length) throw validationError(details);
  return { contentType, tamano, nombre: nombre?.trim() || undefined };
}

const toFoto = (foto) => foto.toJSON();

function findInClub(club, fotoId) {
  if (!mongoose.isObjectIdOrHexString(fotoId)) throw invalidId('fotoId');
  const foto = club.fotos.id(fotoId);
  if (!foto) throw notFound();
  return foto;
}

const list = (club) => club.fotos.map(toFoto);

const get = (club, fotoId) => toFoto(findInClub(club, fotoId));

// Con $push y no con club.save(): así no choca con un PUT del club que llegue a la vez.
async function create(club, { contentType, tamano, nombre }) {
  const _id = new mongoose.Types.ObjectId();
  const key = `${s3.clubPrefix(club.id)}${_id}.${EXTENSIONS[contentType]}`;
  const uploadUrl = await s3.createUploadUrl({ key, contentType, size: tamano });
  const foto = { _id, url: s3.publicUrl(key), key, nombre };
  const { matchedCount } = await Club.updateOne({ _id: club._id }, { $push: { fotos: foto } }, { runValidators: true });
  if (!matchedCount) throw clubNotFound();
  invalidateClubesCache(); // el listado de clubes lleva sus fotos
  return { id: String(_id), url: foto.url, nombre, uploadUrl };
}

// Primero R2: si no responde, la foto sigue en el club y el DELETE se puede repetir.
async function remove(club, fotoId, { requestId } = {}) {
  const foto = findInClub(club, fotoId);
  await s3.deleteObject(foto.key, { requestId });
  // Se filtra por la foto: modifiedCount no sirve, porque timestamps cambia actualizadoEn aunque no quite nada.
  const filter = { _id: club._id, 'fotos._id': foto._id };
  const { matchedCount } = await Club.updateOne(filter, { $pull: { fotos: { _id: foto._id } } });
  if (!matchedCount) throw notFound();
  invalidateClubesCache();
}

const countOfClub = (club) => club.fotos.length;

module.exports = { validate, list, get, create, remove, countOfClub, MAX_BYTES };
