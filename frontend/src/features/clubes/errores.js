import { ApiError } from '../../api/errors.js';

// Un 503 de clubes dice qué dependencia ha fallado (details: [{ field: 'dependency', message: 'geocoding' }]).
// Sirve para el log, no para el admin: el mensaje ya explica qué pasa.
const INTERNO = 'dependency';

/** El mismo error sin los detalles internos, para mostrarlo con ErrorNotice */
export function sinDetallesInternos(err) {
  if (!(err instanceof ApiError) || !err.details.some((d) => d.field === INTERNO)) return err;
  const details = err.details.filter((d) => d.field !== INTERNO);
  return new ApiError(err.status, { error: err.code, message: err.message, details, requestId: err.requestId });
}

// El 403 PLAN_LIMIT_EXCEEDED de clubes trae en el detalle «usadas/máximo» (maxPistas: «2/2»), pensado
// para que el frontend proponga otro plan (infra/pricing/README.md §6). Al admin se le enseña una frase.
const UNIDADES = { maxPistas: ['pista', 'pistas'], maxFotos: ['foto', 'fotos'] };

function fraseDelLimite({ field, message }) {
  const uso = /^(\d+)\/(\d+)$/.exec(message ?? '');
  const unidad = UNIDADES[field];
  if (!uso || !unidad) return message;
  const max = Number(uso[2]);
  return `Tu plan permite ${max} ${max === 1 ? unidad[0] : unidad[1]} y ya tienes ${uso[1]}.`;
}

/** El mismo error con el detalle de PLAN_LIMIT_EXCEEDED en una frase («Tu plan permite 2 pistas y ya tienes 2.») */
export function limiteLegible(err) {
  if (!(err instanceof ApiError) || err.code !== 'PLAN_LIMIT_EXCEEDED') return err;
  const details = err.details.map((d) => ({ ...d, message: fraseDelLimite(d) }));
  return new ApiError(err.status, { error: err.code, message: err.message, details, requestId: err.requestId });
}

/** Lo que enseñan las pantallas de clubes de un error: sin detalles internos y con los límites en una frase */
export const paraMostrar = (err) => limiteLegible(sinDetallesInternos(err));
