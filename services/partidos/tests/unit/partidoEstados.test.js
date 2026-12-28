const { ESTADOS, ESTADOS_FINALES, puedePasar, esFinal } = require('../../src/models/partidoEstados');

describe('Transiciones de estado del partido', () => {
  test.each([
    ['abierto', 'completo'],
    ['abierto', 'aplazado'],
    ['abierto', 'cancelado'],
    ['completo', 'abierto'],
    ['completo', 'jugado'],
    ['completo', 'aplazado'],
    ['completo', 'cancelado'],
    ['aplazado', 'cancelado'],
    ['aplazado', 'abierto'],
    ['aplazado', 'completo'],
  ])('permite %s → %s', (de, a) => {
    expect(puedePasar(de, a)).toBe(true);
  });

  test.each([
    ['abierto', 'jugado'],
    ['aplazado', 'jugado'],
    ['abierto', 'abierto'],
    ['abierto', 'suspendido'],
    ['suspendido', 'abierto'],
  ])('no permite %s → %s', (de, a) => {
    expect(puedePasar(de, a)).toBe(false);
  });

  test.each(['jugado', 'cancelado'])('%s es final: no sale a ningún estado', (final) => {
    expect(esFinal(final)).toBe(true);
    for (const estado of ESTADOS) expect(puedePasar(final, estado)).toBe(false);
  });

  test('solo jugado y cancelado son finales', () => {
    expect(ESTADOS_FINALES).toEqual(['jugado', 'cancelado']);
  });
});
