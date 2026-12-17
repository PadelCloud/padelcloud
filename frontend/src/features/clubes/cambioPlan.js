// Cambio de plan del club en el mock (pricing.md §5 parte a parte), igual que el backend
// (services/clubes/src/pricing/catalog.js, higherOf): lo que se aplica ya es lo más alto de cada parte.
import { ADDONS, isUpgrade } from '../../plan/plans.js';

/** Lo más alto de dos suscripciones { plan, addOns }: el plan más alto y, de cada pack, la cantidad mayor, salvo los que ese plan no admite (Premium no tiene packs) */
export function higherOf(a, b) {
  const plan = isUpgrade(a.plan, b.plan) ? b.plan : a.plan;
  const quantity = (id) => (ADDONS[id].planes.includes(plan) ? Math.max(a.addOns[id] ?? 0, b.addOns[id] ?? 0) : 0);
  return { plan, addOns: Object.fromEntries(Object.keys(ADDONS).map((id) => [id, quantity(id)])) };
}
