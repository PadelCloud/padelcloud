// Renovación del contrato del club en SPACE: reservasMes y torneosMes vuelven a 0 cada mes, no el día 1.
// SPACE suma un mes a la renovación anterior, empezando por el alta (resetTimeStamp de usageLevels), con
// addMonths de date-fns: si el día no existe en ese mes, va al último y a partir de ahí sigue en ese día
// (alta el 31 de enero → 28 de febrero → 28 de marzo). Ver infra/pricing/README.md §4.

/** `date` más un mes, en UTC; si el día no existe en ese mes, su último día (como addMonths de date-fns) */
function addOneMonth(date) {
  const next = new Date(date);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return next;
}

/** Siguiente renovación del contrato posterior a `now`, en ISO 8601 UTC */
export function nextRenewal(altaEn, now = new Date()) {
  let renewal = addOneMonth(new Date(altaEn));
  while (renewal <= now) renewal = addOneMonth(renewal);
  return renewal.toISOString();
}
