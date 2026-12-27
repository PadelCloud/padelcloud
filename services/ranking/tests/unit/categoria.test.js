const { categoria } = require('../../src/elo/categoria');

// Tramos de docs/ranking §2 (los mismos casos que la función de Partidos para los torneos).
describe('Categoría a partir del nivel', () => {
  test.each([
    [1.0, '5a'],
    [2.49, '5a'],
    [2.5, '4a'],
    [3.49, '4a'],
    [3.5, '3a'],
    [4.5, '2a'],
    [5.49, '2a'],
    [5.5, '1a'],
    [7.0, '1a'],
  ])('nivel %p → %s', (nivel, esperada) => {
    expect(categoria(nivel)).toBe(esperada);
  });
});
