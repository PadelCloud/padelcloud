// Franjas de reserva y fechas. Se reserva por horas completas (inicios de hora en hora y
// duración de 1 o 2 h), para que no queden medias horas sueltas entre reservas.
// Las horas son locales (las del club); a la API se mandan en ISO UTC.
export const PASO_MIN = 60;
export const DURACIONES_MIN = [60, 120];
export const DURACION_POR_DEFECTO = 60;
const MS_MIN = 60_000;

const aMinutos = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const aHora = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Día de la semana del horario de Clubes: 1 = lunes … 7 = domingo */
const diaSemana = (date) => date.getDay() || 7;

/**
 * Horas ("HH:MM") a las que se puede empezar una reserva de `duracion` minutos ese día,
 * según el horario del club: [{ dias: [1..7], apertura: "HH:MM", cierre: "HH:MM" }]
 * (docs/clubes). De hora en hora desde la apertura, y la reserva tiene que acabar antes
 * del cierre. Sin franjas ese día → [] (cerrado).
 */
export function franjasDelDia(horario = [], date, duracion = DURACION_POR_DEFECTO) {
  const dia = diaSemana(date);
  return horario
    .filter((f) => f.dias.includes(dia))
    .flatMap((f) => {
      const horas = [];
      for (let t = aMinutos(f.apertura); t + duracion <= aMinutos(f.cierre); t += PASO_MIN) horas.push(t);
      return horas;
    })
    .sort((a, b) => a - b)
    .map(aHora);
}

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

/** Franjas de ese día que aún no han empezado: las pasadas no se muestran */
export const franjasReservables = (horario, date, duracion = DURACION_POR_DEFECTO, now = new Date()) =>
  franjasDelDia(horario, date, duracion).filter((hhmm) => slotRange(date, hhmm, duracion).inicio > now);

/** Inicio y fin de una reserva de `duracion` minutos que empieza a `hhmm` el día `date` */
export function slotRange(date, hhmm, duracion = DURACION_POR_DEFECTO) {
  const [h, m] = hhmm.split(':').map(Number);
  const inicio = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m);
  return { inicio, fin: new Date(inicio.getTime() + duracion * MS_MIN) };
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

/** "1 h", "2 h" (duración entre dos fechas) */
export const duracionTexto = (inicio, fin) => `${(new Date(fin) - new Date(inicio)) / (60 * MS_MIN)} h`;

/** "jue · 18:00 – 19:30" */
export function franjaTexto(inicio, fin) {
  const dia = new Date(inicio).toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '');
  const hora = (d) => new Date(d).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return `${dia} · ${hora(inicio)} – ${hora(fin)}`;
}

/** "jueves, 11 de diciembre" */
export const diaLargo = (date) => new Date(date).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
