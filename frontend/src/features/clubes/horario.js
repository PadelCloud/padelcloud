import { ApiError } from '../../api/errors.js';

// Horario del club: lista de franjas { dias: [1..7], apertura: 'HH:MM', cierre: 'HH:MM' } (1 = lunes)
const DIAS = ['', 'L', 'M', 'X', 'J', 'V', 'S', 'D'];

function diasTexto(dias) {
  if (dias.length === 7) return 'Todos los días';
  const sorted = [...dias].sort();
  const consecutive = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
  return consecutive && sorted.length > 2 ? `${DIAS[sorted[0]]}–${DIAS[sorted.at(-1)]}` : sorted.map((d) => DIAS[d]).join(', ');
}

export function horarioTexto(horario) {
  if (!horario?.length) return 'Horario no indicado';
  return horario.map((f) => `${diasTexto(f.dias)} ${f.apertura}–${f.cierre}`).join(' · ');
}

/** El formulario edita una sola franja para todos los días */
export const horarioSimple = (apertura, cierre) => [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura, cierre }];

const detalle = (err, field) => err.details.find((d) => d.field === field)?.message;

/**
 * Errores del horario para los campos «Abre» y «Cierra» del formulario (una sola franja). El backend los da
 * con la ruta de Mongoose (horario.0.cierre); un error de la lista entera va a «Abre».
 */
export function erroresHorario(err) {
  if (!(err instanceof ApiError)) return { apertura: undefined, cierre: undefined };
  return {
    apertura: detalle(err, 'horario.0.apertura') ?? detalle(err, 'horario.0') ?? detalle(err, 'horario'),
    cierre: detalle(err, 'horario.0.cierre'),
  };
}
