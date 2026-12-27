// Cambio de plan del club en el mock (pricing.md §5 parte a parte), igual que el backend
// (services/clubes/src/pricing/catalog.js, higherOf): lo que se aplica ya es lo más alto de cada parte.
import { ADDONS, isUpgrade, planOf } from '../../plan/plans.js';

/** Lo más alto de dos suscripciones { plan, addOns }: el plan más alto y, de cada pack, la cantidad mayor, salvo los que ese plan no admite (Premium no tiene packs) */
export function higherOf(a, b) {
  const plan = isUpgrade(a.plan, b.plan) ? b.plan : a.plan;
  const quantity = (id) => (ADDONS[id].planes.includes(plan) ? Math.max(a.addOns[id] ?? 0, b.addOns[id] ?? 0) : 0);
  return { plan, addOns: Object.fromEntries(Object.keys(ADDONS).map((id) => [id, quantity(id)])) };
}

/** Qué cambia de `actual` a `pendiente`, en una frase («pasas al plan Básico y el Pack +2 pistas pasa de 2 a 1») */
export function resumenCambio(actual, pendiente) {
  const partes = [];
  if (pendiente.plan !== actual.plan) partes.push(`pasas al plan ${planOf(pendiente.plan).nombre}`);
  Object.values(ADDONS)
    .filter((a) => a.planes.includes(pendiente.plan))
    .forEach((a) => {
      const antes = actual.addOns?.[a.id] ?? 0;
      const despues = pendiente.addOns?.[a.id] ?? 0;
      if (antes !== despues) partes.push(`el ${a.nombre} pasa de ${antes} a ${despues}`);
    });
  return partes.join(' y ');
}
