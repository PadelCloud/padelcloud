const AppError = require('../errors/AppError');
const clubesService = require('../services/clubes');

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const invalid = (field, message) => new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', [{ field, message }]);

// La forma del cuerpo se comprueba aquí; el detalle de cada campo lo valida el esquema. Una franja
// suelta en `horario` se comprueba aquí porque Mongoose la metería en una lista sin avisar.
function clubBody(req) {
  const body = req.body;
  if (!isObject(body)) throw invalid('body', 'Debe ser un objeto JSON con los datos del club');
  if (body.horario != null && !Array.isArray(body.horario)) throw invalid('horario', 'Debe ser una lista de franjas');
  return body;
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
  await clubesService.remove(req.club);
  res.status(204).end();
}

module.exports = { create, get, replace, remove };
