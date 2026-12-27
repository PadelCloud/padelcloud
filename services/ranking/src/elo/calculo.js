/** ELO con el que empieza un jugador que la Lambda no conoce y del que no llega ninguno (docs/ranking §2). */
const ELO_INICIAL = 1500;
const K_POR_DEFECTO = 32;

const media = ([a, b]) => (a + b) / 2;

/** Probabilidad de que gane quien tiene `eloA` frente a quien tiene `eloB` (fórmula ELO clásica). */
const esperado = (eloA, eloB) => 1 / (1 + 10 ** ((eloB - eloA) / 400));

/**
 * Nuevos ELO de un partido de parejas. Cada pareja juega con la media de sus dos jugadores; los ganadores suman
 * el mismo `delta` que restan los perdedores (suma cero), redondeado a entero.
 * @param {number[][]} parejas `[[a, b], [c, d]]`, ELO actuales en el orden de `parejas` de `POST /elo`
 * @param {0|1} ganadora índice de la pareja ganadora
 * @returns {number[][]} los nuevos ELO, en el mismo orden
 */
function calcularElo(parejas, ganadora, k = K_POR_DEFECTO) {
  const perdedora = 1 - ganadora;
  const delta = Math.round(k * (1 - esperado(media(parejas[ganadora]), media(parejas[perdedora]))));
  return parejas.map((pareja, i) => pareja.map((elo) => Math.round(elo) + (i === ganadora ? delta : -delta)));
}

module.exports = { calcularElo, esperado, ELO_INICIAL, K_POR_DEFECTO };
