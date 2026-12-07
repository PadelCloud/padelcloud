const service = require('../services/jugadores');
const { AppError } = require('../middlewares/errors');

const BASE = '/api/v1/jugadores';
const QUERY_RULES = {
  nivel: { min: 1, max: 7 },
  limit: { min: 1, max: 100, integer: true, fallback: 20 },
  offset: { min: 0, max: Number.MAX_SAFE_INTEGER, integer: true, fallback: 0 },
};

const notFound = () => new AppError(404, 'NOT_FOUND', 'El jugador no existe');

function parseListQuery(query) {
  const result = {};
  const details = [];
  for (const [field, { min, max, integer, fallback }] of Object.entries(QUERY_RULES)) {
    const raw = query[field];
    if (raw === undefined) {
      result[field] = fallback;
      continue;
    }
    const value = Number(raw);
    const valid = String(raw).trim() !== '' && value >= min && value <= max && (!integer || Number.isInteger(value));
    if (valid) result[field] = value;
    else details.push({ field, message: `Debe ser un número${integer ? ' entero' : ''} entre ${min} y ${max}` });
  }
  if (query.ciudad !== undefined) {
    if (typeof query.ciudad === 'string' && query.ciudad.trim()) result.ciudad = query.ciudad.trim();
    else details.push({ field: 'ciudad', message: 'Debe ser un texto no vacío' });
  }
  if (details.length) throw new AppError(400, 'VALIDATION_ERROR', 'Los parámetros de la consulta no son válidos', details);
  return result;
}

function view(jugador, user) {
  const body = jugador.toJSON();
  if (body.id !== user.id) delete body.email;
  return body;
}

function ensureOwner(req) {
  if (req.params.id.toLowerCase() !== req.user.id) {
    throw new AppError(403, 'FORBIDDEN', 'Solo puedes modificar tu propio perfil');
  }
}

async function create(req, res) {
  const jugador = await service.create(req.body);
  res.status(201).location(`${BASE}/${jugador.id}`).json(jugador);
}

async function list(req, res) {
  const { items, total } = await service.list(parseListQuery(req.query));
  res.set('X-Total-Count', String(total)).json(items.map((jugador) => view(jugador, req.user)));
}

async function get(req, res) {
  const jugador = await service.findById(req.params.id);
  if (!jugador) throw notFound();
  res.json(view(jugador, req.user));
}

async function update(req, res) {
  ensureOwner(req);
  const jugador = await service.update(req.params.id, req.body);
  if (!jugador) throw notFound();
  res.json(jugador);
}

async function remove(req, res) {
  ensureOwner(req);
  if (!(await service.remove(req.params.id))) throw notFound();
  res.status(204).end();
}

module.exports = { create, list, get, update, remove };
