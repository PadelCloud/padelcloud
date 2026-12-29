/** Matchmaking por nivel (docs/partidos/README.md, «Unirse y salir»). */
const MARGEN_NIVEL = 0.5;

/** `true` si el nivel está a 0,5 o menos del que pide el partido. Se redondea: 2.2 - 1.7 da 0.5000000000000002. */
const encajaNivel = (nivelObjetivo, nivel) => Math.round(Math.abs(nivel - nivelObjetivo) * 100) / 100 <= MARGEN_NIVEL;

module.exports = { MARGEN_NIVEL, encajaNivel };
