const { ganadora, estaTerminado, esPosible } = require('../../src/models/partidoResultado');

const set = ([pareja1, pareja2]) => ({ pareja1, pareja2 });
const sets = (...marcadores) => marcadores.map(set);
const alReves = (marcadores) => marcadores.map(([a, b]) => [b, a]);

const TERMINADOS = [[6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [7, 5], [7, 6]];
const A_MEDIAS = [[0, 0], [4, 2], [5, 4], [5, 5], [6, 5], [6, 6]];
const IMPOSIBLES = [[8, 2], [7, 3], [8, 6], [7, 0], [7, 4], [7, 7], [10, 8]];

describe('Marcador de un set', () => {
  test.each([...TERMINADOS, ...alReves(TERMINADOS)])('%i-%i está terminado', (a, b) => {
    expect(estaTerminado(set([a, b]))).toBe(true);
    expect(esPosible(set([a, b]))).toBe(true);
  });

  test.each([...A_MEDIAS, ...alReves(A_MEDIAS)])('%i-%i está a medias', (a, b) => {
    expect(estaTerminado(set([a, b]))).toBe(false);
    expect(esPosible(set([a, b]))).toBe(true);
  });

  test.each([...IMPOSIBLES, ...alReves(IMPOSIBLES)])('%i-%i es imposible', (a, b) => {
    expect(esPosible(set([a, b]))).toBe(false);
  });
});

describe('Pareja ganadora de un resultado', () => {
  // Las cinco primeras filas son la tabla de docs/partidos/README.md («Resultado y pareja ganadora»).
  const CASOS = [
    ['6-3 y el 2.º a medias 3-5', [[6, 3], [3, 5]], 0],
    ['1-1 y por delante en el 3.º a medias 4-2', [[6, 3], [3, 6], [4, 2]], 0],
    ['1-1 y el 3.º a medias 2-2', [[6, 3], [3, 6], [2, 2]], null],
    ['1-1 sin empezar el 3.º', [[6, 3], [3, 6]], null],
    ['1.er set a medias 4-2', [[4, 2]], 0],
    ['6-3 y el 2.º a medias empatado 2-2', [[6, 3], [2, 2]], 0],
    ['dos sets a cero', [[6, 4], [7, 5]], 0],
    ['1-1 y el 3.º terminado', [[6, 4], [3, 6], [7, 5]], 0],
    ['más sets con menos juegos', [[0, 6], [7, 5], [7, 5]], 0],
    ['un solo set empatado', [[5, 5]], null],
    ['sin sets', [], null],
  ];

  test.each(CASOS)('%s', (_caso, marcadores, esperada) => {
    expect(ganadora(sets(...marcadores))).toBe(esperada);
  });

  test.each(CASOS.filter(([, , esperada]) => esperada === 0))('al revés gana la pareja 2: %s', (_caso, marcadores) => {
    expect(ganadora(sets(...alReves(marcadores)))).toBe(1);
  });
});
