// Resultado de un partido. Mismas reglas que el servicio (docs/partidos, «Resultado y pareja ganadora»): un set acaba
// a 6 con 2 de ventaja, 7-5 o 7-6; solo el último puede quedar a medias, y una pareja tiene que ir ganando.
export const MAX_SETS = 3;
const JUEGOS_SET = 6;
const VENTAJA = 2;

export const SET_VACIO = { pareja1: '', pareja2: '' };

/** Las tres formas de hacer parejas con 4 jugadores: [0] y [1] juegan contra [2] y [3] */
export const parejasPosibles = ([a, b, c, d]) => [
  [a, b, c, d],
  [a, c, b, d],
  [a, d, b, c],
];

function estaTerminado({ pareja1, pareja2 }) {
  const mayor = Math.max(pareja1, pareja2);
  const menor = Math.min(pareja1, pareja2);
  if (mayor === JUEGOS_SET) return mayor - menor >= VENTAJA;
  return mayor === JUEGOS_SET + 1 && menor >= JUEGOS_SET - 1 && menor <= JUEGOS_SET;
}

const esPosible = (set) => estaTerminado(set) || Math.max(set.pareja1, set.pareja2) <= JUEGOS_SET;
const porDelante = (a, b) => (a === b ? null : a > b ? 0 : 1);

/** 0 si gana la pareja1, 1 si gana la pareja2 y null si van empatadas: más sets y, si empatan, el set a medias */
export function ganadora(sets) {
  const ganados = sets.filter(estaTerminado).map((s) => porDelante(s.pareja1, s.pareja2));
  const aMedias = sets.find((s) => !estaTerminado(s));
  const porSets = porDelante(ganados.filter((g) => g === 0).length, ganados.filter((g) => g === 1).length);
  return porSets ?? (aMedias ? porDelante(aMedias.pareja1, aMedias.pareja2) : null);
}

const esEntero = (texto) => /^\d{1,2}$/.test(String(texto).trim());

function errorDelSet(set, esUltimo) {
  if (!esEntero(set.pareja1) || !esEntero(set.pareja2)) return 'Escribe los juegos de las dos parejas';
  const numeros = { pareja1: Number(set.pareja1), pareja2: Number(set.pareja2) };
  if (!esPosible(numeros)) return 'Ese marcador no es posible: un set acaba 6-4, 7-5 o 7-6, por ejemplo';
  if (!esUltimo && !estaTerminado(numeros)) return 'Solo el último set puede quedar a medias';
  return null;
}

/**
 * Lee lo escrito en el formulario. Devuelve { sets, ganadora } si es válido y, si no, { errores, general }:
 * `errores` tiene el mensaje de cada set (o null) y `general`, el del conjunto.
 */
export function leerResultado(filas) {
  const errores = filas.map((set, i) => errorDelSet(set, i === filas.length - 1));
  if (errores.some(Boolean)) return { errores, general: null };
  const sets = filas.map((s) => ({ pareja1: Number(s.pareja1), pareja2: Number(s.pareja2) }));
  const gana = ganadora(sets);
  if (gana === null) return { errores, general: 'Van empatadas: para guardar el resultado, una pareja tiene que ir ganando' };
  return { sets, ganadora: gana };
}

/** "6-3 · 6-4" */
export const resultadoTexto = (sets) => sets.map((s) => `${s.pareja1}-${s.pareja2}`).join(' · ');
