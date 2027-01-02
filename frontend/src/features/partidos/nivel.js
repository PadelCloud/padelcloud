// Niveles y emparejamiento. Mismas reglas que el servicio (docs/partidos §2): se encaja a 0,5 o menos.
export const NIVEL_MIN = 1;
export const NIVEL_MAX = 7;
const MARGEN = 0.5;

/** Los niveles que se pueden pedir al abrir un partido: 1, 1,5 … 7 */
export const NIVELES = Array.from({ length: (NIVEL_MAX - NIVEL_MIN) * 2 + 1 }, (_, i) => NIVEL_MIN + i / 2);

// Quita el error de coma flotante: 2.2 - 0.5 da 1.7000000000000002.
const redondear = (n) => Math.round(n * 100) / 100;
const limitar = (n) => Math.min(NIVEL_MAX, Math.max(NIVEL_MIN, n));

/** Entre qué niveles se buscan partidos para un jugador, sin salirse de la escala */
export const rangoNivel = (nivel) => ({ min: limitar(redondear(nivel - MARGEN)), max: limitar(redondear(nivel + MARGEN)) });

export const formatNivel = (nivel) => String(nivel).replace('.', ',');

/** "3 a 4" */
export function rangoTexto(nivel) {
  const { min, max } = rangoNivel(nivel);
  return `${formatNivel(min)} a ${formatNivel(max)}`;
}

/**
 * Cómo le va el nivel de un partido a un jugador: 'libre' (no pide nivel), 'encaja', 'encima' o 'debajo'
 * (el partido, respecto al jugador) y 'desconocido' si no sabemos el nivel del jugador.
 */
export function ajusteNivel(nivelObjetivo, nivel) {
  if (nivelObjetivo == null) return 'libre';
  if (nivel == null) return 'desconocido';
  if (redondear(Math.abs(nivelObjetivo - nivel)) <= MARGEN) return 'encaja';
  return nivelObjetivo > nivel ? 'encima' : 'debajo';
}

/** ¿El nivel impide unirse? Si no lo sabemos, decide el servicio. */
export const fueraDeNivel = (nivelObjetivo, nivel) => ['encima', 'debajo'].includes(ajusteNivel(nivelObjetivo, nivel));
