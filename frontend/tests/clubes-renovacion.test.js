import { describe, expect, it } from 'vitest';
import { nextRenewal } from '../src/features/clubes/renovacion.js';

// SPACE renueva reservasMes y torneosMes sumando un mes a la renovación anterior, empezando por el alta del
// contrato; si el día no existe en ese mes, va al último (infra/pricing/README.md §4)
describe('nextRenewal (clubes)', () => {
  const alta = '2026-09-14T10:30:00.000Z';

  it('si la renovación de este mes ya pasó, es el mismo día del mes siguiente', () => {
    expect(nextRenewal(alta, new Date('2026-12-20T09:00:00Z'))).toBe('2027-01-14T10:30:00.000Z');
  });

  it('si la renovación de este mes aún no ha llegado, es este mes', () => {
    expect(nextRenewal(alta, new Date('2026-12-10T09:00:00Z'))).toBe('2026-12-14T10:30:00.000Z');
  });

  it('el mismo día de la renovación cuenta la hora del alta', () => {
    expect(nextRenewal(alta, new Date('2026-12-14T09:00:00Z'))).toBe('2026-12-14T10:30:00.000Z');
    expect(nextRenewal(alta, new Date('2026-12-14T10:30:00Z'))).toBe('2027-01-14T10:30:00.000Z');
  });

  it('un club dado de alta hoy renueva dentro de un mes', () => {
    expect(nextRenewal('2026-12-14T08:00:00.000Z', new Date('2026-12-14T08:00:01Z'))).toBe('2027-01-14T08:00:00.000Z');
  });

  it('con un alta el día 31, el primer mes corto pasa al último día y ya se queda en él, como SPACE', () => {
    const finDeMes = '2026-01-31T12:00:00.000Z';
    expect(nextRenewal(finDeMes, new Date('2026-02-05T00:00:00Z'))).toBe('2026-02-28T12:00:00.000Z');
    expect(nextRenewal(finDeMes, new Date('2026-03-01T00:00:00Z'))).toBe('2026-03-28T12:00:00.000Z');
    expect(nextRenewal(finDeMes, new Date('2027-04-10T00:00:00Z'))).toBe('2027-04-28T12:00:00.000Z');
  });

  it('con un alta el día 30 pasa lo mismo', () => {
    expect(nextRenewal('2026-01-30T12:00:00.000Z', new Date('2026-03-10T00:00:00Z'))).toBe('2026-03-28T12:00:00.000Z');
  });

  it('en un año bisiesto el mes corto acaba el 29', () => {
    const alta = '2028-01-31T12:00:00.000Z';
    expect(nextRenewal(alta, new Date('2028-02-05T00:00:00Z'))).toBe('2028-02-29T12:00:00.000Z');
    expect(nextRenewal(alta, new Date('2028-03-01T00:00:00Z'))).toBe('2028-03-29T12:00:00.000Z');
  });

  it('de diciembre pasa a enero del año siguiente', () => {
    expect(nextRenewal('2026-03-05T00:00:00.000Z', new Date('2026-12-06T00:00:00Z'))).toBe('2027-01-05T00:00:00.000Z');
  });
});
