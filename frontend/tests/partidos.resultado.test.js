import { describe, expect, it } from 'vitest';
import { ganadora, leerResultado, parejasPosibles, resultadoTexto } from '../src/features/partidos/resultado.js';

/** '6-3 6-4' → lo que hay escrito en el formulario */
const filas = (texto) => texto.split(' ').map((s) => s.split('-')).map(([pareja1, pareja2]) => ({ pareja1, pareja2 }));

describe('partidos · parejas', () => {
  it('las tres formas de repartir a 4 jugadores, siempre con los cuatro', () => {
    const opciones = parejasPosibles(['a', 'b', 'c', 'd']);

    expect(opciones).toEqual([['a', 'b', 'c', 'd'], ['a', 'c', 'b', 'd'], ['a', 'd', 'b', 'c']]);
  });
});

describe('partidos · leer el resultado', () => {
  it.each([
    ['6-3 6-4', 0],
    ['3-6 4-6', 1],
    ['6-3 4-6 7-5', 0],
    ['6-7 7-6 2-4', 1],
    ['6-3 2-4', 0],
    ['3-2', 0],
  ])('%s es válido y gana la pareja %i', (texto, gana) => {
    const leido = leerResultado(filas(texto));

    expect(leido.ganadora).toBe(gana);
    expect(resultadoTexto(leido.sets)).toBe(texto.replaceAll(' ', ' · '));
    expect(ganadora(leido.sets)).toBe(gana);
  });

  it.each([
    ['falta un marcador', [{ pareja1: '6', pareja2: '' }], 0, /Escribe los juegos/],
    ['no es un número', [{ pareja1: '6', pareja2: '-1' }], 0, /Escribe los juegos/],
    ['un set que no existe', filas('8-6'), 0, /no es posible/],
    ['7-4 no existe', filas('7-4'), 0, /no es posible/],
    ['un set a medias que no es el último', filas('5-3 6-4'), 0, /Solo el último/],
  ])('no es válido si %s', (_caso, sets, fila, mensaje) => {
    const leido = leerResultado(sets);

    expect(leido.sets).toBeUndefined();
    expect(leido.errores[fila]).toMatch(mensaje);
  });

  it.each(['6-3 3-6', '6-3 3-6 2-2', '4-4'])('%s: van empatadas', (texto) => {
    const leido = leerResultado(filas(texto));

    expect(leido.sets).toBeUndefined();
    expect(leido.general).toMatch(/empatadas/);
  });
});
