/** Tramos por `nivel` de docs/ranking §2 (intervalos semiabiertos), del más alto al más bajo. */
const TRAMOS = [
  [5.5, '1a'],
  [4.5, '2a'],
  [3.5, '3a'],
  [2.5, '4a'],
];
const CATEGORIAS = ['1a', '2a', '3a', '4a', '5a'];

/** Categoría de un jugador a partir de su nivel declarado (1–7). Por debajo de 2.5, `5a`. */
const categoria = (nivel) => TRAMOS.find(([minimo]) => nivel >= minimo)?.[1] ?? '5a';

module.exports = { categoria, CATEGORIAS };
