/**
 * Estados de un partido y transiciones permitidas (docs/partidos/README.md, «Estados de un partido»).
 * Quedarse en el mismo estado no es una transición: la idempotencia del PUT la resuelve el servicio.
 */
const ESTADOS = ['abierto', 'completo', 'jugado', 'aplazado', 'cancelado'];

const TRANSICIONES = {
  abierto: ['completo', 'aplazado', 'cancelado'],
  completo: ['abierto', 'jugado', 'aplazado', 'cancelado'],
  // De aplazado solo se vuelve a jugar con otra reserva: lo comprueba el servicio.
  aplazado: ['abierto', 'completo', 'cancelado'],
  jugado: [],
  cancelado: [],
};

const ESTADOS_FINALES = ESTADOS.filter((estado) => TRANSICIONES[estado].length === 0);

function puedePasar(de, a) {
  return (TRANSICIONES[de] ?? []).includes(a);
}

function esFinal(estado) {
  return ESTADOS_FINALES.includes(estado);
}

module.exports = { ESTADOS, ESTADOS_FINALES, puedePasar, esFinal };
