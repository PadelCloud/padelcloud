// Límites del plan del club que aplica Reservas (CLAUDE.md §7, infra/pricing/README.md §4).
// Reglas puras: las aplican el middleware limiteDelPlan (src/middlewares/plan.js) y el
// servicio, que consume reservasMes con conConsumo (src/services/plan.js).
const { diasEntre } = require('../services/horario');

const cambiaLaHora = (reserva, { inicio, fin }) =>
  reserva.inicio.getTime() !== inicio.getTime() || reserva.fin.getTime() !== fin.getTime();

const limites = Object.freeze({
  // Valor fijo del plan (3, 7 o 14 días): hasta dónde se puede reservar. Cuenta días de
  // calendario en hora de España, como la pantalla: con 3, de hoy al día 3 a cualquier hora.
  antelacion: Object.freeze({
    limite: 'antelacionDias',
    cumple: ({ inicio }, dias, ahora = new Date()) => diasEntre(ahora, inicio) <= dias,
    mensaje: (dias) => `El plan del club solo permite reservar con ${dias} días de antelación`,
  }),
  // Se consume 1 por reserva; cancelar no lo devuelve.
  reservasMes: Object.freeze({
    funcionalidad: 'reservasOnline',
    limite: 'reservasMes',
    mensaje: (n) => `El club ha alcanzado el límite de ${n} reservas este mes`,
  }),
});

module.exports = { limites, cambiaLaHora };
