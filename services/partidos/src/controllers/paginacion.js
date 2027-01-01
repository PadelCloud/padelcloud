const AppError = require('../errors/AppError');

const LIMIT = { defecto: 20, max: 100 };

const parametroInvalido = (field, message) =>
  new AppError(400, 'VALIDATION_ERROR', 'Los parámetros no son válidos', [{ field, message }]);

/** Lee un entero de la query dentro del rango; si no viene, el valor por defecto. Fuera de rango → 400. */
function entero(query, campo, { min, max = Infinity }, defecto) {
  if (query[campo] === undefined) return defecto;
  const valor = Number(query[campo]);
  if (Number.isInteger(valor) && valor >= min && valor <= max) return valor;
  const rango = max === Infinity ? `mayor o igual que ${min}` : `entre ${min} y ${max}`;
  throw parametroInvalido(campo, `Debe ser un número entero ${rango}`);
}

/** `?limit=` (por defecto 20, máximo 100) y `?offset=` (comunicacion.md §2). */
function paginacion(query) {
  return {
    limit: entero(query, 'limit', { min: 1, max: LIMIT.max }, LIMIT.defecto),
    offset: entero(query, 'offset', { min: 0 }, 0),
  };
}

/** Responde la página con el total en `X-Total-Count`. */
function enviarPagina(res, { items, total }) {
  res.set('X-Total-Count', String(total)).json(items);
}

module.exports = { paginacion, enviarPagina, parametroInvalido };
