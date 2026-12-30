const { encajaNivel } = require('../../src/models/partidoNivel');

describe('encajaNivel · nivelObjetivo ± 0,5, con los extremos incluidos', () => {
  test.each([
    [3.5, 3.5],
    [3.5, 3],
    [3.5, 4],
    [1, 1.5],
    [7, 6.5],
    [1.7, 2.2], // 2.2 - 1.7 = 0.5000000000000002 en coma flotante
  ])('objetivo %d y jugador %d: encaja', (objetivo, nivel) => {
    expect(encajaNivel(objetivo, nivel)).toBe(true);
  });

  test.each([
    [3.5, 2.9],
    [3.5, 4.1],
    [3.5, 1],
    [1, 7],
  ])('objetivo %d y jugador %d: no encaja', (objetivo, nivel) => {
    expect(encajaNivel(objetivo, nivel)).toBe(false);
  });
});
