import { describe, expect, it } from 'vitest';
import { nextRenewal } from '../src/features/clubes/renovacion.js';

// SPACE renueva reservasMes y torneosMes cada mes contado desde el alta del contrato (infra/pricing/README.md)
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

  it('con un alta a final de mes usa el último día de los meses más cortos', () => {
    const finDeMes = '2026-01-31T12:00:00.000Z';
    expect(nextRenewal(finDeMes, new Date('2027-02-05T00:00:00Z'))).toBe('2027-02-28T12:00:00.000Z');
    expect(nextRenewal(finDeMes, new Date('2027-03-01T00:00:00Z'))).toBe('2027-03-31T12:00:00.000Z');
    expect(nextRenewal(finDeMes, new Date('2027-04-10T00:00:00Z'))).toBe('2027-04-30T12:00:00.000Z');
  });

  it('de diciembre pasa a enero del año siguiente', () => {
    expect(nextRenewal('2026-03-05T00:00:00.000Z', new Date('2026-12-06T00:00:00Z'))).toBe('2027-01-05T00:00:00.000Z');
  });
});
