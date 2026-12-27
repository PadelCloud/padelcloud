// HTTP de /clubes/{id}/pistas. En las rutas del dueño, requireClubOwner deja el club en req.club.
const pistasService = require('../services/pistas');
const clubesService = require('../services/clubes');

const location = (pista) => `/api/v1/clubes/${pista.clubId}/pistas/${pista.id}`;

// Antes del límite del plan: un cuerpo inválido no gasta una llamada a SPACE.
async function validateBody(req, res, next) {
  req.input = await pistasService.validate(req.body ?? {});
  next();
}

// Lo que ya tiene el club, para requireLimit('maxPistas').
const countOfClub = (req) => pistasService.countByClub(req.params.id);

async function list(req, res) {
  const club = await clubesService.findById(req.params.id);
  const { pistas, total } = await pistasService.list(club, req.page);
  res.set('X-Total-Count', String(total)).json(pistas);
}

async function get(req, res) {
  const club = await clubesService.findById(req.params.id);
  res.json(await pistasService.get(club, req.params.pistaId));
}

async function create(req, res) {
  const pista = await pistasService.create(req.club, req.input);
  res.status(201).location(location(pista)).json(pista);
}

async function replace(req, res) {
  res.json(await pistasService.replace(req.club, req.params.pistaId, req.input));
}

async function remove(req, res) {
  await pistasService.remove(req.club, req.params.pistaId);
  res.status(204).end();
}

module.exports = { validateBody, countOfClub, list, get, create, replace, remove };
