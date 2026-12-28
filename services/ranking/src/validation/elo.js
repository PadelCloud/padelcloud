const { validationError } = require('../errors');

const OBJECT_ID = /^[0-9a-f]{24}$/i;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isObjectId = (value) => typeof value === 'string' && OBJECT_ID.test(value);
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isNumberIn = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const isPareja = (pareja) => Array.isArray(pareja) && pareja.length === 2;

/** Reglas de un jugador de `parejas`. `elo` es opcional: la Lambda usa el suyo si ya lo conoce. */
function validarJugador(jugador, path, fail) {
  if (!isObject(jugador)) return fail(path, 'Debe ser un objeto con los datos del jugador');
  if (!isObjectId(jugador.jugadorId)) fail(`${path}.jugadorId`, 'Debe ser un ObjectId');
  if (!isText(jugador.nombre)) fail(`${path}.nombre`, 'Es obligatorio');
  if (!isText(jugador.ciudad)) fail(`${path}.ciudad`, 'Es obligatoria');
  if (!isNumberIn(jugador.nivel, 1, 7)) fail(`${path}.nivel`, 'Debe ser un número entre 1 y 7');
  if (jugador.elo != null && !isNumberIn(jugador.elo, 0, Infinity)) fail(`${path}.elo`, 'Debe ser un número ≥ 0');
}

function validarParejas(parejas, fail) {
  if (!Array.isArray(parejas) || parejas.length !== 2 || !parejas.every(isPareja)) {
    return fail('parejas', 'Deben ser 2 parejas de 2 jugadores');
  }
  parejas.forEach((pareja, p) => pareja.forEach((jugador, j) => validarJugador(jugador, `parejas[${p}][${j}]`, fail)));
  const ids = parejas.flat().map((jugador) => String(jugador?.jugadorId).toLowerCase());
  if (new Set(ids).size !== ids.length) fail('parejas', 'Los 4 jugadores tienen que ser distintos');
}

const datosJugador = ({ jugadorId, nombre, nivel, elo, ciudad }) => ({
  jugadorId: jugadorId.toLowerCase(),
  nombre: nombre.trim(),
  nivel,
  elo: elo ?? undefined,
  ciudad: ciudad.trim(),
});

/**
 * Valida el cuerpo de `POST /elo` (comunicacion.md §7.4) y devuelve solo los campos que usa la Lambda.
 * Si algo falla → 400 `VALIDATION_ERROR` con un `details` por cada campo.
 */
function validarElo(body) {
  if (!isObject(body)) throw validationError([{ field: 'body', message: 'Debe ser un objeto JSON' }]);
  const details = [];
  const fail = (field, message) => details.push({ field, message });
  if (!isObjectId(body.partidoId)) fail('partidoId', 'Debe ser un ObjectId');
  if (!isObjectId(body.clubId)) fail('clubId', 'Debe ser un ObjectId');
  if (body.ganadora !== 0 && body.ganadora !== 1) fail('ganadora', 'Debe ser 0 o 1');
  validarParejas(body.parejas, fail);
  if (details.length) throw validationError(details);
  return {
    partidoId: body.partidoId.toLowerCase(),
    clubId: body.clubId.toLowerCase(),
    ganadora: body.ganadora,
    parejas: body.parejas.map((pareja) => pareja.map(datosJugador)),
  };
}

module.exports = { validarElo };
