import { describe, expect, it } from 'vitest';
import { higherOf } from '../src/features/clubes/cambioPlan.js';

// pricing.md §5 parte a parte, como el backend (services/clubes/src/pricing/catalog.js): lo que se aplica ya
// es lo más alto de cada parte; si no coincide con lo pedido, el cambio completo espera a la renovación.
const packs = (packPistas, packReservas) => ({ packPistas, packReservas });
const sin = packs(0, 0);

describe('higherOf (clubes)', () => {
  it.each([
    ['el plan más alto', { plan: 'pro', addOns: sin }, { plan: 'basico', addOns: sin }, { plan: 'pro', addOns: sin }],
    ['de cada pack, la cantidad mayor', { plan: 'pro', addOns: packs(2, 0) }, { plan: 'pro', addOns: packs(0, 1) }, { plan: 'pro', addOns: packs(2, 1) }],
    ['el plan de uno y los packs del otro', { plan: 'basico', addOns: packs(5, 0) }, { plan: 'pro', addOns: sin }, { plan: 'pro', addOns: packs(5, 0) }],
    ['sin los packs que el plan no admite (Premium)', { plan: 'basico', addOns: packs(2, 1) }, { plan: 'premium', addOns: sin }, { plan: 'premium', addOns: sin }],
    ['Premium frente a Pro con packs', { plan: 'premium', addOns: sin }, { plan: 'pro', addOns: packs(0, 3) }, { plan: 'premium', addOns: sin }],
  ])('%s', (_caso, a, b, expected) => {
    expect(higherOf(a, b)).toEqual(expected);
    expect(higherOf(b, a)).toEqual(expected);
  });

  it('cuenta como 0 un pack que no viene', () => {
    expect(higherOf({ plan: 'pro', addOns: {} }, { plan: 'pro', addOns: { packReservas: 1 } })).toEqual({ plan: 'pro', addOns: packs(0, 1) });
  });
});
