import { describe, expect, it } from 'vitest';
import { dayBounds, franjasDelDia, franjasReservables, nextDays, overlaps, precioDe, slotRange } from '../src/features/reservas/horario.js';

describe('reservas · horario', () => {
  const LUNES = new Date(2026, 11, 14);
  const DOMINGO = new Date(2026, 11, 20);

  it('franjasDelDia reparte el horario del club en partidos de 90 minutos que acaban antes del cierre', () => {
    const horario = [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '09:00', cierre: '22:00' }];

    expect(franjasDelDia(horario, LUNES)).toEqual(['09:00', '10:30', '12:00', '13:30', '15:00', '16:30', '18:00', '19:30']);
  });

  it('franjasDelDia usa la franja de ese día (1 = lunes, 7 = domingo) y junta mañana y tarde', () => {
    const horario = [
      { dias: [1, 2, 3, 4, 5], apertura: '09:00', cierre: '12:00' },
      { dias: [1, 2, 3, 4, 5], apertura: '17:00', cierre: '20:00' },
      { dias: [7], apertura: '10:00', cierre: '11:30' },
    ];

    expect(franjasDelDia(horario, LUNES)).toEqual(['09:00', '10:30', '17:00', '18:30']);
    expect(franjasDelDia(horario, DOMINGO)).toEqual(['10:00']);
  });

  it('franjasDelDia devuelve [] si el club no abre ese día o no tiene horario', () => {
    expect(franjasDelDia([{ dias: [1], apertura: '09:00', cierre: '22:00' }], DOMINGO)).toEqual([]);
    expect(franjasDelDia(undefined, LUNES)).toEqual([]);
  });

  it('nextDays empieza hoy y avanza de día en día', () => {
    const days = nextDays(3, new Date(2026, 11, 31, 20, 0));

    expect(days.map((d) => d.w)[0]).toBe('hoy');
    expect(days.map((d) => d.date.getDate())).toEqual([31, 1, 2]);
  });

  it('franjasReservables quita las que ya han empezado', () => {
    const horario = [{ dias: [1], apertura: '09:00', cierre: '22:00' }];
    const lunesALas = (h, m) => new Date(2026, 11, 14, h, m);

    expect(franjasReservables(horario, LUNES, lunesALas(19, 22))).toEqual(['19:30']);
    expect(franjasReservables(horario, LUNES, lunesALas(19, 30))).toEqual([]);
    expect(franjasReservables(horario, LUNES, lunesALas(8, 0))).toHaveLength(8);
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
