/**
 * Pareja que gana más sets: 0 (pareja1), 1 (pareja2) o null si ninguna gana.
 * Son los valores de `ganadora` en POST /elo (comunicacion.md §7.4).
 */
function ganadora(sets) {
  const ganadosPareja1 = sets.filter((set) => set.pareja1 > set.pareja2).length;
  const ganadosPareja2 = sets.filter((set) => set.pareja2 > set.pareja1).length;
  if (ganadosPareja1 === ganadosPareja2) return null;
  return ganadosPareja1 > ganadosPareja2 ? 0 : 1;
}

module.exports = { ganadora };
