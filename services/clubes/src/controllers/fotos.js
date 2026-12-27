// HTTP de /clubes/{id}/fotos. En las rutas del dueño, requireClubOwner deja el club en req.club.
const fotosService = require('../services/fotos');
const clubesService = require('../services/clubes');

const location = (clubId, fotoId) => `/api/v1/clubes/${clubId}/fotos/${fotoId}`;

function validateBody(req, res, next) {
  req.input = fotosService.validate(req.body ?? {});
  next();
}

// Lo que ya tiene el club, para requireLimit('maxFotos').
const countOfClub = (req) => fotosService.countOfClub(req.club);

async function list(req, res) {
  res.json(fotosService.list(await clubesService.findById(req.params.id)));
}

async function get(req, res) {
  res.json(fotosService.get(await clubesService.findById(req.params.id), req.params.fotoId));
}

async function create(req, res) {
  const foto = await fotosService.create(req.club, req.input);
  res.status(201).location(location(req.club.id, foto.id)).json(foto);
}

async function remove(req, res) {
  await fotosService.remove(req.club, req.params.fotoId, { requestId: req.id });
  res.status(204).end();
}

module.exports = { validateBody, countOfClub, list, get, create, remove };
