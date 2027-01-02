/** Niveles y matchmaking por nivel (docs/partidos/README.md, «Unirse y salir» y «Matchmaking según el plan»). */
const NIVEL_MIN = 1;
const NIVEL_MAX = 7;
const MARGEN_NIVEL = 0.5;

/** Quita el error de coma flotante: 2.2 - 0.5 da 1.7000000000000002. */
const redondear = (nivel) => Math.round(nivel * 100) / 100;

/** Los niveles objetivo que encajan con un jugador: a 0,5 o menos del suyo, con los extremos incluidos. */
const rangoNivel = (nivel) => ({ min: redondear(nivel - MARGEN_NIVEL), max: redondear(nivel + MARGEN_NIVEL) });

/** `true` si el nivel del jugador encaja con el que pide el partido. */
function encajaNivel(nivelObjetivo, nivel) {
  const { min, max } = rangoNivel(nivel);
  return nivelObjetivo >= min && nivelObjetivo <= max;
}

module.exports = { NIVEL_MIN, NIVEL_MAX, MARGEN_NIVEL, rangoNivel, encajaNivel };
