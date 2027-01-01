const { encajaNivel, rangoNivel } = require('../../src/models/partidoNivel');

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

describe('rangoNivel · los niveles objetivo que encajan con un jugador, para buscarlos en Mongo', () => {
  test('sin errores de coma flotante en los extremos', () => {
    expect(rangoNivel(3.5)).toEqual({ min: 3, max: 4 });
    expect(rangoNivel(2.2)).toEqual({ min: 1.7, max: 2.7 }); // 2.2 - 0.5 = 1.7000000000000002
  });
});
