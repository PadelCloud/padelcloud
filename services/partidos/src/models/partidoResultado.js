/**
 * Reglas del resultado de un partido (docs/partidos/README.md, «Resultado y pareja ganadora»).
 * Un set terminado es 6 con 2 de ventaja, 7-5 o 7-6. Solo el último puede quedar a medias
 * (se acaba la hora de pista).
 */
const JUEGOS_SET = 6;
const VENTAJA = 2;

function estaTerminado({ pareja1, pareja2 }) {
  const mayor = Math.max(pareja1, pareja2);
  const menor = Math.min(pareja1, pareja2);
  if (mayor === JUEGOS_SET) return mayor - menor >= VENTAJA;
  return mayor === JUEGOS_SET + 1 && menor >= JUEGOS_SET - 1 && menor <= JUEGOS_SET;
}

function esPosible(set) {
  return estaTerminado(set) || Math.max(set.pareja1, set.pareja2) <= JUEGOS_SET;
}

/** 0 si va por delante la pareja1, 1 si va la pareja2 y null si van empatadas. */
function porDelante(puntos1, puntos2) {
  if (puntos1 === puntos2) return null;
  return puntos1 > puntos2 ? 0 : 1;
}

const delanteEnSet = (set) => porDelante(set.pareja1, set.pareja2);

function delanteEnSetsTerminados(sets) {
  const ganadores = sets.filter(estaTerminado).map(delanteEnSet);
  return porDelante(ganadores.filter((g) => g === 0).length, ganadores.filter((g) => g === 1).length);
}

/**
 * Gana la pareja con más sets terminados y, si empatan, la que va por delante en el set a medias.
 * Devuelve 0 (pareja1), 1 (pareja2) o null: los valores de `ganadora` en POST /elo (comunicacion.md §7.4).
 */
function ganadora(sets) {
  const aMedias = sets.find((set) => !estaTerminado(set));
  return delanteEnSetsTerminados(sets) ?? (aMedias ? delanteEnSet(aMedias) : null);
}

module.exports = { estaTerminado, esPosible, ganadora };
