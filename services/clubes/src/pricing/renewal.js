// Renovación del contrato del club en SPACE: cuando reservasMes y torneosMes vuelven a 0. Es cada mes
// contado desde el alta, no el día 1 (docs/clubes/README.md, fila del 2026-12-14). SPACE suma un mes a
// la renovación anterior con addMonths de date-fns: si el día no existe en ese mes, va al último y a
// partir de ahí sigue en ese día (alta el 31 de enero → 28 de febrero → 28 de marzo). Es el mismo
// cálculo que frontend/src/features/clubes/renovacion.js (infra/pricing/README.md §4).

// `date` más un mes, en UTC; si el día no existe en ese mes, su último día.
function addOneMonth(date) {
  const next = new Date(date);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return next;
}

// SPACE solo adelanta resetTimeStamp cuando evalúa el club: si nadie lo ha usado desde la última
// renovación, el contrato trae una fecha pasada. Se avanza mes a mes hasta la siguiente.
function nextRenewal(resetTimeStamp, now = new Date()) {
  let renewal = new Date(resetTimeStamp);
  while (renewal <= now) renewal = addOneMonth(renewal);
  return renewal;
}

module.exports = { nextRenewal };
