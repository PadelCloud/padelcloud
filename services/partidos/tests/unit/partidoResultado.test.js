const { ganadora } = require('../../src/models/partidoResultado');

const sets = (...marcadores) => marcadores.map(([pareja1, pareja2]) => ({ pareja1, pareja2 }));

describe('Pareja ganadora de un resultado', () => {
  test.each([
    ['dos sets a cero', sets([6, 4], [7, 5]), 0],
    ['remontada en el tercer set', sets([6, 4], [3, 6], [5, 7]), 1],
    ['un solo set', sets([2, 6]), 1],
  ])('%s', (_caso, resultado, esperada) => {
    expect(ganadora(resultado)).toBe(esperada);
  });

  test('gana quien se lleva más sets, no más juegos', () => {
    expect(ganadora(sets([0, 6], [7, 5], [7, 5]))).toBe(0);
  });

  test.each([
    ['empate a un set', sets([6, 4], [4, 6])],
    ['sin sets', []],
  ])('no hay ganadora: %s', (_caso, resultado) => {
    expect(ganadora(resultado)).toBeNull();
  });
});
