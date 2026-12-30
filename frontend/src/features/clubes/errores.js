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
