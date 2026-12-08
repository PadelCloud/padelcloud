import { describe, expect, test } from 'vitest';
import { disponibilidadTexto, formatNivel, NIVELES } from '../src/features/jugadores/jugador.js';

describe('disponibilidadTexto', () => {
  test('sin franjas', () => {
    expect(disponibilidadTexto([])).toBe('Sin indicar');
    expect(disponibilidadTexto(undefined)).toBe('Sin indicar');
  });

  test('días seguidos como rango, sueltos separados y toda la semana', () => {
    expect(
      disponibilidadTexto([
        { dias: [5, 1, 2, 3, 4], apertura: '18:00', cierre: '21:00' },
        { dias: [7, 6], apertura: '10:00', cierre: '13:00' },
        { dias: [1, 2, 3, 4, 5, 6, 7], apertura: '08:00', cierre: '09:00' },
      ]),
    ).toBe('L–V 18:00–21:00 · S, D 10:00–13:00 · Todos los días 08:00–09:00');
  });
});

test('niveles de 1 a 7 en medios puntos y con coma decimal', () => {
  expect(NIVELES[0]).toBe('1');
  expect(NIVELES.at(-1)).toBe('7');
  expect(NIVELES).toHaveLength(13);
  expect(formatNivel(4.5)).toBe('4,5');
});
