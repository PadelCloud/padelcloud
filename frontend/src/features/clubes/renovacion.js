// Renovación del contrato del club en SPACE: reservasMes y torneosMes vuelven a 0 cada mes contado
// desde el alta (resetTimeStamp de usageLevels), no el día 1. Ver infra/pricing/README.md.

/** El día y la hora de `alta` en el mes indicado; si ese mes es más corto, su último día */
function sameDayIn(alta, year, month) {
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const d = new Date(alta);
  d.setUTCFullYear(year, month, Math.min(alta.getUTCDate(), lastDay));
  return d;
}

/** Siguiente renovación del contrato posterior a `now`, en ISO 8601 UTC */
export function nextRenewal(altaEn, now = new Date()) {
  const alta = new Date(altaEn);
  const [year, month] = [now.getUTCFullYear(), now.getUTCMonth()];
  const thisMonth = sameDayIn(alta, year, month);
  return (thisMonth > now ? thisMonth : sameDayIn(alta, year, month + 1)).toISOString();
}
