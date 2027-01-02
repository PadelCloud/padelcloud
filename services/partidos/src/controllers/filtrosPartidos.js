const { NIVEL_MIN, NIVEL_MAX } = require('../models/partidoNivel');
const { parametroInvalido } = require('./paginacion');

function leerNivel(valor) {
  const nivel = Number(valor);
  if (nivel >= NIVEL_MIN && nivel <= NIVEL_MAX) return nivel;
  throw parametroInvalido('nivel', `Debe ser un número entre ${NIVEL_MIN} y ${NIVEL_MAX}`);
}

/** Un parámetro repetido llega como lista: tampoco vale. */
function leerJugador(valor) {
  if (typeof valor === 'string' && /^[0-9a-f]{24}$/i.test(valor)) return valor;
  throw parametroInvalido('jugador', 'Debe ser el id de un jugador');
}

/** `?abiertos=true` y `?nivel=`, que solo tiene sentido con los abiertos (docs/partidos §2). */
function filtrosAbiertos({ abiertos, nivel }) {
  if (abiertos !== undefined && abiertos !== 'true') throw parametroInvalido('abiertos', 'Solo admite el valor true');
  if (nivel === undefined) return { abiertos: abiertos === 'true' };
  if (abiertos === undefined) throw parametroInvalido('nivel', 'Solo se puede usar con abiertos=true');
  return { abiertos: true, nivel: leerNivel(nivel) };
}

/** Los filtros de `GET /partidos`. `?jugador=` se puede combinar con los demás. */
function filtrosPartidos({ jugador, ...resto }) {
  const filtros = filtrosAbiertos(resto);
  return jugador === undefined ? filtros : { ...filtros, jugador: leerJugador(jugador) };
}

module.exports = { filtrosPartidos };
