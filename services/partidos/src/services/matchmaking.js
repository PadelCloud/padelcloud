const AppError = require('../errors/AppError');
const space = require('../clients/space');

/** Matchmaking por nivel según el plan del CLUB del partido (docs/partidos §2, «Matchmaking según el plan»). */

const FUNCIONALIDAD = 'matchmaking';
// Lo máximo que se puede guardar el plan de un club (infra/pricing/README.md §3.2).
const CADUCIDAD_MS = 60 * 1000;

/** clubId → { respuesta, caduca }. Se guarda la promesa: dos listados a la vez comparten la consulta. */
const guardados = new Map();

/** Un club sin contrato (404), por ejemplo recién borrado, no tiene matchmaking: no estropea la lista de los demás. */
async function preguntar(clubId, ctx) {
  try {
    return await space.tieneFuncionalidad(clubId, FUNCIONALIDAD, ctx);
  } catch (err) {
    if (err.upstreamStatus === 404) return false;
    throw err;
  }
}

/** Lo que tiene el club, preguntado hace menos de 60 s. Un fallo de SPACE no se guarda. */
function incluido(clubId, ctx) {
  const guardado = guardados.get(clubId);
  if (guardado && guardado.caduca > Date.now()) return guardado.respuesta;
  const respuesta = preguntar(clubId, ctx).catch((err) => {
    guardados.delete(clubId);
    throw err;
  });
  guardados.set(clubId, { respuesta, caduca: Date.now() + CADUCIDAD_MS });
  return respuesta;
}

/** De estos clubes, los que tienen matchmaking: una consulta por club, a la vez. Si SPACE falla → 503. */
async function conMatchmaking(clubIds, ctx) {
  const respuestas = await Promise.all(clubIds.map((clubId) => incluido(String(clubId), ctx)));
  return clubIds.filter((_clubId, i) => respuestas[i]);
}

/**
 * Pedir un nivel necesita matchmaking en el plan del club: si no, 403. Un partido sin nivel no consulta SPACE.
 * Pregunta siempre, sin usar lo guardado: así una subida de plan vale al momento.
 */
async function exigirMatchmaking({ clubId, nivelObjetivo }, ctx) {
  if (nivelObjetivo == null) return;
  if (await space.tieneFuncionalidad(String(clubId), FUNCIONALIDAD, ctx)) return;
  throw new AppError(403, 'FEATURE_NOT_IN_PLAN', 'El plan del club no incluye partidos por nivel', [
    { field: 'nivelObjetivo', message: 'Este club solo admite partidos sin nivel' },
  ]);
}

module.exports = { conMatchmaking, exigirMatchmaking };
