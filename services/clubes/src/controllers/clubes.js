const AppError = require('../errors/AppError');
const clubesService = require('../services/clubes');

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// El cuerpo tiene que ser un objeto JSON; el detalle de cada campo lo valida el esquema.
function clubBody(req) {
  if (!isObject(req.body)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', [
      { field: 'body', message: 'Debe ser un objeto JSON con los datos del club' },
    ]);
  }
  return req.body;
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
