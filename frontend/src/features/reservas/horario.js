// Franjas de reserva y fechas (las mismas del mockup: partidos de 90 minutos).
// Las horas son locales (las del club); a la API se mandan en ISO UTC.
export const SLOTS = ['09:00', '10:30', '12:00', '13:30', '15:00', '16:30', '18:00', '19:30', '21:00'];
export const DURACION_MIN = 90;
const MS_MIN = 60_000;

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Los próximos `n` días a partir de hoy (índice 0 = hoy) */
export function nextDays(n, now = new Date()) {
  const today = startOfDay(now);
  return Array.from({ length: n }, (_, i) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    return {
      i,
      date,
      w: i === 0 ? 'hoy' : date.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', ''),
      n: date.getDate(),
      m: date.toLocaleDateString('es-ES', { month: 'short' }).replace('.', ''),
    };
  });
}

/** Inicio y fin de la franja `hhmm` del día `date` */
export function slotRange(date, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const inicio = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m);
  return { inicio, fin: new Date(inicio.getTime() + DURACION_MIN * MS_MIN) };
}

/** Límites del día en ISO, para pedir la ocupación de ese día */
export function dayBounds(date) {
  const desde = startOfDay(date);
  const hasta = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() + 1);
  return { desde: desde.toISOString(), hasta: hasta.toISOString() };
}

/** ¿Se solapan dos intervalos { inicio, fin }? (fechas o ISO) */
export const overlaps = (a, b) => new Date(a.inicio) < new Date(b.fin) && new Date(a.fin) > new Date(b.inicio);

/** Precio de la reserva según el precio por hora de la pista */
export const precioDe = (pista, inicio, fin) => (pista.precioHora * (new Date(fin) - new Date(inicio))) / (60 * MS_MIN);

/** "jue · 18:00 – 19:30" */
export function franjaTexto(inicio, fin) {
  const dia = new Date(inicio).toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '');
  const hora = (d) => new Date(d).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return `${dia} · ${hora(inicio)} – ${hora(fin)}`;
}

/** "jueves, 11 de diciembre" */
export const diaLargo = (date) => new Date(date).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
