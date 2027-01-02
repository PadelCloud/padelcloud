const space = require('../clients/space');
const { AppError } = require('../errors');

const FUNCIONALIDAD = 'rankingClub';
// Lo máximo que se puede guardar el plan de un club (infra/pricing/README.md §3.2).
const CADUCIDAD_MS = 60 * 1000;

/** clubId → { incluida, caduca }. Vive lo que el contenedor de la Lambda. */
const guardados = new Map();

/**
 * Si el plan del club incluye el ranking propio, preguntado hace menos de 60 s. Solo se guardan clubes con contrato:
 * el id llega de una ruta pública y los inventados llenarían la memoria.
 */
async function incluyeRanking(clubId, requestId) {
  const guardado = guardados.get(clubId);
  if (guardado?.caduca > Date.now()) return guardado.incluida;
  const { contrato, incluida } = await space.consultarFuncionalidad(clubId, FUNCIONALIDAD, requestId);
  if (!contrato) {
    guardados.delete(clubId);
    throw new AppError(404, 'NOT_FOUND', 'El club no existe');
  }
  guardados.set(clubId, { incluida, caduca: Date.now() + CADUCIDAD_MS });
  return incluida;
}

/** El ranking de un club solo se enseña si su plan incluye `rankingClub` (Premium); si no → 403. */
async function exigirRankingClub(clubId, requestId) {
  if (await incluyeRanking(clubId, requestId)) return;
  throw new AppError(403, 'FEATURE_NOT_IN_PLAN', 'El plan del club no incluye el ranking propio', [
    { field: 'club', message: 'Este club no tiene ranking propio' },
  ]);
}

module.exports = { exigirRankingClub };
