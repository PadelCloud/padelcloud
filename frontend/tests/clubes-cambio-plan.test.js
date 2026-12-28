import { describe, expect, it } from 'vitest';
import { higherOf, resumenCambio } from '../src/features/clubes/cambioPlan.js';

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

// Texto del cambio programado en Suscripción y en el Panel: con el mismo plan, lo que cambia son los packs.
describe('resumenCambio (clubes)', () => {
  it('nombra el plan nuevo si cambia el plan', () => {
    expect(resumenCambio({ plan: 'pro', addOns: sin }, { plan: 'basico', addOns: sin })).toBe('pasas al plan Básico');
  });

  it('con el mismo plan, dice cómo queda cada pack que cambia', () => {
    expect(resumenCambio({ plan: 'pro', addOns: packs(0, 1) }, { plan: 'pro', addOns: sin })).toBe('el Pack +500 reservas pasa de 1 a 0');
  });

  it('junta el plan y los packs que cambian', () => {
    expect(resumenCambio({ plan: 'pro', addOns: packs(2, 1) }, { plan: 'basico', addOns: packs(1, 1) })).toBe('pasas al plan Básico y el Pack +2 pistas pasa de 2 a 1');
  });

  it('a Premium no menciona los packs, que ese plan no tiene', () => {
    expect(resumenCambio({ plan: 'basico', addOns: packs(2, 0) }, { plan: 'premium', addOns: sin })).toBe('pasas al plan Premium');
  });
});
