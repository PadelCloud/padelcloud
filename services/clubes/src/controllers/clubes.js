const { validationError } = require('../errors/common');
const clubesService = require('../services/clubes');
const listadoClubes = require('../services/listadoClubes');

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalid = (field, message) => validationError([{ field, message }]);

// La forma del cuerpo se comprueba aquí; el detalle de cada campo lo valida el esquema. Una franja
// suelta en `horario` se comprueba aquí porque Mongoose la metería en una lista sin avisar.
function clubBody(req) {
  const body = req.body;
  if (!isObject(body)) throw invalid('body', 'Debe ser un objeto JSON con los datos del club');
  if (body.horario != null && !Array.isArray(body.horario)) throw invalid('horario', 'Debe ser una lista de franjas');
  return body;
}

// ?cerca=lat,lng (admite espacios junto a la coma) y ?q= de hasta 100 caracteres. Un parámetro
// repetido llega como lista y es un error.
const COORDENADAS = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/;
const MAX_Q = 100;
const CERCA_INVALIDO = { field: 'cerca', message: 'Debe ser lat,lng, con la latitud entre -90 y 90 y la longitud entre -180 y 180' };
const Q_INVALIDO = { field: 'q', message: `Debe ser un texto de ${MAX_Q} caracteres como mucho` };

function readCerca(value) {
  if (value === undefined) return { cerca: null };
  const match = typeof value === 'string' && COORDENADAS.exec(value);
  const [lat, lng] = match ? [Number(match[1]), Number(match[2])] : [];
  if (!match || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { error: CERCA_INVALIDO };
  return { cerca: { lat, lng } };
}

function readQ(value) {
  if (value === undefined) return { q: null };
  const text = typeof value === 'string' ? value.trim() : null;
  if (text === null || text.length > MAX_Q) return { error: Q_INVALIDO };
  return { q: text || null };
}

function listQuery(req) {
  const { cerca, error: cercaError } = readCerca(req.query.cerca);
  const { q, error: qError } = readQ(req.query.q);
  const details = [cercaError, qError].filter(Boolean);
  if (details.length) throw validationError(details);
  return { cerca, q };
}

// paginate ya ha dejado { limit, offset } en req.page.
async function list(req, res) {
  const { clubes, total } = await listadoClubes.list(listQuery(req), req.page, { requestId: req.id });
  res.set('X-Total-Count', String(total)).json(clubes);
}

const respond = (req, club) => clubesService.toResponse(club, { requestId: req.id });

async function create(req, res) {
  const club = await clubesService.create(req.user.id, clubBody(req), { requestId: req.id });
  res.status(201).location(`/api/v1/clubes/${club.id}`).json(await respond(req, club));
}

async function get(req, res) {
  res.json(await respond(req, await clubesService.findById(req.params.id)));
}

// requireClubOwner ya ha cargado el club y comprobado que es del admin.
async function replace(req, res) {
  res.json(await respond(req, await clubesService.replace(req.club, clubBody(req), { requestId: req.id })));
}

async function remove(req, res) {
  await clubesService.remove(req.club, { requestId: req.id });
  res.status(204).end();
}

module.exports = { list, create, get, replace, remove };
