// Traduce los errores de la API a mensajes para el usuario. El código (`error`) no basta: un 409 CONFLICT al unirse
// puede ser que el partido se haya llenado o que el jugador tenga otra reserva, así que se mira también el partido.
import { ApiError } from '../../api/errors.js';
import { fueraDeNivel, formatNivel, rangoTexto } from './nivel.js';
import { juega } from './partido.js';

const CAIDO = [502, 503, 504];

const SIN_SERVICIO = {
  partidos: 'Los partidos no están disponibles ahora mismo. Inténtalo en unos minutos.',
  reservas: 'Las reservas no están disponibles ahora mismo. Inténtalo en unos minutos.',
  space: 'Ahora mismo no podemos comprobar el plan de los clubes. Inténtalo en unos minutos.',
};
const SIN_SERVICIO_GENERICO = 'El servicio no responde ahora mismo. Inténtalo en unos minutos.';

/** El mismo error con otro mensaje. ErrorNotice ofrece «Reintentar» con un 503, así que un 502 o 504 cuentan igual. */
function conMensaje(err, message, details = []) {
  const status = CAIDO.includes(err.status) ? 503 : err.status;
  return new ApiError(status, { error: err.code, message, details, requestId: err.requestId });
}

export const esCaida = (err) => err?.status === 0 || CAIDO.includes(err?.status);

/** Servicio caído: dice qué no funciona, sin nombres internos. undefined si es otro error. */
function mensajeCaida(err) {
  if (!CAIDO.includes(err.status)) return undefined;
  const servicio = err.details.find((d) => d.field === 'dependency')?.message;
  if (servicio) return SIN_SERVICIO[servicio] ?? SIN_SERVICIO_GENERICO;
  // Un 503 sin dependencia lo escribe Partidos para el usuario («Todavía no tenemos tu nivel…»).
  return err.code === 'SERVICE_UNAVAILABLE' ? undefined : SIN_SERVICIO_GENERICO;
}

/** Errores comunes a todas las pantallas */
export function traducir(err) {
  if (!(err instanceof ApiError)) return err;
  const caida = mensajeCaida(err);
  return caida ? conMensaje(err, caida) : err;
}

/** Al abrir un partido */
export function errorAlAbrir(err) {
  if (err.code === 'FEATURE_NOT_IN_PLAN') {
    return conMensaje(err, 'Este club no empareja por nivel', [
      { field: 'nivelObjetivo', message: 'Elige «Cualquiera» para abrir el partido sin pedir nivel.' },
    ]);
  }
  if (err.code === 'INVALID_STATE') return conMensaje(err, 'Esta reserva está cancelada o ya ha empezado. Elige otra.');
  return traducir(err);
}

/** Al unirse. `partido` es como está después del fallo, recién leído (o como estaba, si no se ha podido leer). */
export function errorAlUnirse(err, { partido, nivel, userId }) {
  if (err.status === 403 && fueraDeNivel(partido.nivelObjetivo, nivel)) {
    return conMensaje(err, `Tu nivel es ${formatNivel(nivel)} y este partido pide ${formatNivel(partido.nivelObjetivo)}. Puedes unirte a partidos de nivel ${rangoTexto(nivel)}.`);
  }
  if (err.status === 409) {
    if (juega(partido, userId)) return conMensaje(err, 'Ya estás en este partido.');
    if (partido.estado === 'completo') return conMensaje(err, 'El partido se acaba de llenar. Busca otro o abre uno con tu reserva.');
    if (err.code === 'INVALID_STATE') return conMensaje(err, 'Ya no te puedes unir: el partido ha empezado o se ha cancelado.');
    if (/otra reserva/i.test(err.message)) return conMensaje(err, 'Ya tienes otra reserva a esa hora.');
    return conMensaje(err, 'El partido ha cambiado mientras te unías. Vuelve a intentarlo.');
  }
  return traducir(err);
}

/** Al salir o cancelar */
export function errorAlDejarlo(err) {
  if (err.code === 'INVALID_STATE') return conMensaje(err, 'El partido ya ha empezado o ha terminado: ya no se puede cambiar.');
  return traducir(err);
}

/** Al registrar el resultado */
export function errorAlRegistrar(err) {
  if (err.code === 'INVALID_STATE') {
    return conMensaje(err, 'No se puede guardar el resultado: el partido aún no ha empezado, se ha cancelado o ya tiene otro resultado.');
  }
  if (err.code === 'CONFLICT') return conMensaje(err, 'El partido ha cambiado mientras escribías el resultado. Vuelve a abrirlo.');
  return traducir(err);
}
