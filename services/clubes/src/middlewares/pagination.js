const AppError = require('../errors/AppError');

// Paginación común de los listados (comunicacion.md §2): ?limit= (20 por defecto, máximo 100) y ?offset=.
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const INTEGER = /^\d+$/;

// null si no es un entero dentro del rango.
function readInteger(value, fallback, min, max) {
  if (value === undefined) return fallback;
  if (!INTEGER.test(value)) return null;
  const number = Number(value);
  return number >= min && number <= max ? number : null;
}

// Deja { limit, offset } en req.page.
function paginate(req, res, next) {
  const limit = readInteger(req.query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT);
  const offset = readInteger(req.query.offset, 0, 0, Number.MAX_SAFE_INTEGER);
  const details = [];
  if (limit === null) details.push({ field: 'limit', message: `Debe ser un entero entre 1 y ${MAX_LIMIT}` });
  if (offset === null) details.push({ field: 'offset', message: 'Debe ser un entero mayor o igual que 0' });
  if (details.length) throw new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', details);
  req.page = { limit, offset };
  next();
}

module.exports = paginate;
