const { NIVEL_MIN, NIVEL_MAX } = require('../models/partidoNivel');
const { parametroInvalido } = require('./paginacion');

function leerNivel(valor) {
  const nivel = Number(valor);
  if (nivel >= NIVEL_MIN && nivel <= NIVEL_MAX) return nivel;
  throw parametroInvalido('nivel', `Debe ser un número entre ${NIVEL_MIN} y ${NIVEL_MAX}`);
}

/** `?abiertos=true` y `?nivel=`, que solo tiene sentido con los abiertos (docs/partidos §2). */
function filtrosPartidos({ abiertos, nivel }) {
  if (abiertos !== undefined && abiertos !== 'true') throw parametroInvalido('abiertos', 'Solo admite el valor true');
  if (nivel === undefined) return { abiertos: abiertos === 'true' };
  if (abiertos === undefined) throw parametroInvalido('nivel', 'Solo se puede usar con abiertos=true');
  return { abiertos: true, nivel: leerNivel(nivel) };
}

module.exports = { filtrosPartidos };
