const { validationError } = require('../errors');
const { CATEGORIAS } = require('../elo/categoria');
const { isObjectId, isText } = require('./reglas');

const LIMIT = { defecto: 20, max: 100 };

/** Entero de la query dentro del rango; si no viene, `defecto`. `NaN` si no es válido. */
function entero(valor, { min, max = Number.MAX_SAFE_INTEGER, defecto }) {
  if (valor === undefined) return defecto;
  const numero = /^\d+$/.test(valor) ? Number(valor) : NaN;
  return numero >= min && numero <= max ? numero : NaN;
}

/**
 * Valida la query de `GET /ranking` (comunicacion.md §7.5): `ciudad`, `categoria`, `club`, `limit` y `offset`, todos
 * opcionales. Si algo falla → 400 `VALIDATION_ERROR` con un `details` por cada parámetro.
 */
function validarConsulta({ ciudad, categoria, club, limit, offset }) {
  const details = [];
  const comprobar = (field, ok, message) => ok || details.push({ field, message });
  const pagina = {
    limit: entero(limit, { min: 1, max: LIMIT.max, defecto: LIMIT.defecto }),
    offset: entero(offset, { min: 0, defecto: 0 }),
  };
  comprobar('ciudad', ciudad === undefined || isText(ciudad), 'Debe ser un texto no vacío');
  comprobar('categoria', categoria === undefined || CATEGORIAS.includes(categoria), `Debe ser una de: ${CATEGORIAS.join(', ')}`);
  comprobar('club', club === undefined || isObjectId(club), 'Debe ser un ObjectId');
  comprobar('limit', !Number.isNaN(pagina.limit), `Debe ser un número entero entre 1 y ${LIMIT.max}`);
  comprobar('offset', !Number.isNaN(pagina.offset), 'Debe ser un número entero mayor o igual que 0');
  if (details.length) throw validationError(details);
  return { ciudad: ciudad?.trim(), categoria, club: club?.toLowerCase(), pagina };
}

module.exports = { validarConsulta };
