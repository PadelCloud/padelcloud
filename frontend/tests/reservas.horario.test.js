import { describe, expect, it } from 'vitest';
import { dayBounds, nextDays, overlaps, precioDe, slotRange } from '../src/features/reservas/horario.js';

describe('reservas · horario', () => {
  it('nextDays empieza hoy y avanza de día en día', () => {
    const days = nextDays(3, new Date(2026, 11, 31, 20, 0));

    expect(days.map((d) => d.w)[0]).toBe('hoy');
    expect(days.map((d) => d.date.getDate())).toEqual([31, 1, 2]);
  });

  it('slotRange da una franja de 90 minutos en hora local', () => {
    const { inicio, fin } = slotRange(new Date(2026, 11, 20), '19:30');

    expect([inicio.getHours(), inicio.getMinutes()]).toEqual([19, 30]);
    expect((fin - inicio) / 60000).toBe(90);
  });

  it('dayBounds cubre el día completo', () => {
    const { desde, hasta } = dayBounds(new Date(2026, 11, 20, 15, 0));

    expect((new Date(hasta) - new Date(desde)) / 3_600_000).toBe(24);
  });

  it('overlaps no cuenta como solape una franja justo a continuación', () => {
    const a = { inicio: '2026-12-20T18:00:00Z', fin: '2026-12-20T19:30:00Z' };

    expect(overlaps(a, { inicio: '2026-12-20T19:00:00Z', fin: '2026-12-20T20:00:00Z' })).toBe(true);
    expect(overlaps(a, { inicio: '2026-12-20T19:30:00Z', fin: '2026-12-20T21:00:00Z' })).toBe(false);
  });

  it('precioDe cobra el precio por hora de la pista por la duración', () => {
    expect(precioDe({ precioHora: 16 }, '2026-12-20T18:00:00Z', '2026-12-20T19:30:00Z')).toBe(24);
  });
});
