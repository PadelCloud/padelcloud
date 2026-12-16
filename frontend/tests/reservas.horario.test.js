import { describe, expect, it } from 'vitest';
import { dayBounds, duracionTexto, franjasDelDia, franjasReservables, nextDays, overlaps, precioDe, slotRange } from '../src/features/reservas/horario.js';

describe('reservas · horario', () => {
  const LUNES = new Date(2026, 11, 14);
  const DOMINGO = new Date(2026, 11, 20);

  it('franjasDelDia da inicios de hora en hora y la reserva acaba antes del cierre', () => {
    const horario = [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '18:00', cierre: '22:00' }];

    expect(franjasDelDia(horario, LUNES)).toEqual(['18:00', '19:00', '20:00', '21:00']);
    expect(franjasDelDia(horario, LUNES, 120)).toEqual(['18:00', '19:00', '20:00']);
  });

  it('franjasDelDia usa la franja de ese día (1 = lunes, 7 = domingo) y junta mañana y tarde', () => {
    const horario = [
      { dias: [1, 2, 3, 4, 5], apertura: '09:00', cierre: '12:00' },
      { dias: [1, 2, 3, 4, 5], apertura: '17:00', cierre: '20:00' },
      { dias: [7], apertura: '10:00', cierre: '11:30' },
    ];

    expect(franjasDelDia(horario, LUNES)).toEqual(['09:00', '10:00', '11:00', '17:00', '18:00', '19:00']);
    expect(franjasDelDia(horario, DOMINGO)).toEqual(['10:00']);
    expect(franjasDelDia(horario, DOMINGO, 120)).toEqual([]);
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

    expect(franjasReservables(horario, LUNES, 60, lunesALas(19, 22))).toEqual(['20:00', '21:00']);
    expect(franjasReservables(horario, LUNES, 120, lunesALas(19, 22))).toEqual(['20:00']);
    expect(franjasReservables(horario, LUNES, 60, lunesALas(21, 0))).toEqual([]);
    expect(franjasReservables(horario, LUNES, 60, lunesALas(8, 0))).toHaveLength(13);
  });

  it('slotRange da la reserva con la duración pedida (1 h por defecto), en hora local', () => {
    const dia = new Date(2026, 11, 20);
    const minutos = ({ inicio, fin }) => (fin - inicio) / 60000;

    expect([slotRange(dia, '19:00').inicio.getHours(), slotRange(dia, '19:00').inicio.getMinutes()]).toEqual([19, 0]);
    expect(minutos(slotRange(dia, '19:00'))).toBe(60);
    expect(minutos(slotRange(dia, '19:00', 120))).toBe(120);
  });

  it('duracionTexto da las horas de la reserva', () => {
    expect(duracionTexto('2026-12-20T18:00:00Z', '2026-12-20T20:00:00Z')).toBe('2 h');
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
