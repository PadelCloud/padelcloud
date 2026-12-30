// Horario del club y precio de una reserva. Funciones puras (sin BD ni Express).
// Las horas del horario son hora local de España (acordado con P2, docs/clubes): `inicio`
// y `fin` llegan en UTC y se pasan a Europe/Madrid antes de comparar.
const ZONA = 'Europe/Madrid';
const DIAS = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
const MS_MIN = 60_000;

const MS_DIA = 86_400_000;

const formato = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONA, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const formatoFecha = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });

// Número de día (desde 1970) de la fecha de España: para contar días de calendario.
const diaDe = (fecha) => Date.parse(formatoFecha.format(fecha)) / MS_DIA;

// Días de calendario, en hora de España, de `desde` a `hasta` (hoy → 0, mañana → 1…).
const diasEntre = (desde, hasta) => diaDe(hasta) - diaDe(desde);

// Día de la semana (1 = lunes) y minuto del día de una fecha, en hora de España.
function horaLocal(fecha) {
  const p = Object.fromEntries(formato.formatToParts(fecha).map(({ type, value }) => [type, value]));
  return { dia: DIAS[p.weekday], minuto: Number(p.hour) * 60 + Number(p.minute) };
}

const aMinutos = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const minutosEntre = (inicio, fin) => (fin - inicio) / MS_MIN;

// horario: [{ dias: [1..7], apertura: "HH:MM", cierre: "HH:MM" }]. La reserva tiene que caber
// entera en una franja del día en que empieza. Sin horario (pistas de antes de que Clubes lo
// enviara) no se limita.
function estaAbierto(horario, inicio, fin) {
  if (!Array.isArray(horario) || horario.length === 0) return true;
  const { dia, minuto } = horaLocal(inicio);
  const acaba = minuto + minutosEntre(inicio, fin);
  return horario.some((f) => f.dias.includes(dia) && aMinutos(f.apertura) <= minuto && acaba <= aMinutos(f.cierre));
}

// precioHora × horas, redondeado a céntimos. Sin precioHora (o con fin antes que inicio, que
// rechaza el modelo), sin precio.
function precioDe(precioHora, inicio, fin) {
  if (precioHora == null || fin <= inicio) return undefined;
  return Math.round(precioHora * (minutosEntre(inicio, fin) / 60) * 100) / 100;
}

module.exports = { estaAbierto, precioDe, diasEntre };
