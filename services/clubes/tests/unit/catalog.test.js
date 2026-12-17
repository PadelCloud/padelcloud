// Catálogo del pricing (B7): lee infra/pricing/PadelCloud.yml, el mismo que tiene cargado SPACE.
const catalog = require('../../src/pricing/catalog');

const sin = { packPistas: 0, packReservas: 0 };

describe('catálogo del pricing', () => {
  test('tiene los planes y add-ons de PadelCloud.yml', () => {
    expect(catalog.planNames()).toEqual(['basico', 'pro', 'premium']);
    expect(catalog.addOnNames()).toEqual(['packPistas', 'packReservas']);
    expect(catalog.addOn('packPistas')).toEqual({ price: 9, availableFor: ['basico', 'pro'], extensions: { maxPistas: 2 }, min: 1, max: 10 });
  });

  const packs = (packPistas, packReservas) => ({ packPistas, packReservas });

  test.each([
    ['el plan más alto', { plan: 'pro', addOns: sin }, { plan: 'basico', addOns: sin }, { plan: 'pro', addOns: sin }],
    ['de cada pack, la cantidad mayor', { plan: 'pro', addOns: packs(2, 0) }, { plan: 'pro', addOns: packs(0, 1) }, { plan: 'pro', addOns: packs(2, 1) }],
    ['el plan de uno y los packs del otro', { plan: 'basico', addOns: packs(5, 0) }, { plan: 'pro', addOns: sin }, { plan: 'pro', addOns: packs(5, 0) }],
    ['sin los packs que el plan no admite (Premium)', { plan: 'basico', addOns: packs(2, 1) }, { plan: 'premium', addOns: sin }, { plan: 'premium', addOns: sin }],
    ['Premium frente a Pro con packs', { plan: 'premium', addOns: sin }, { plan: 'pro', addOns: packs(0, 3) }, { plan: 'premium', addOns: sin }],
  ])('higherOf: %s', (_caso, a, b, expected) => {
    expect(catalog.higherOf(a, b)).toEqual(expected);
    expect(catalog.higherOf(b, a)).toEqual(expected);
  });

  test('Básico no fija límites en el plan: valen los defaultValue', () => {
    expect(catalog.limitOf({ plan: 'basico', addOns: sin }, 'maxPistas')).toBe(2);
    expect(catalog.limitOf({ plan: 'basico', addOns: sin }, 'maxFotos')).toBe(3);
  });

  test('los packs suman a su límite y no a los demás', () => {
    const basicoConPacks = { plan: 'basico', addOns: { packPistas: 3, packReservas: 1 } };
    expect(catalog.limitOf(basicoConPacks, 'maxPistas')).toBe(8);
    expect(catalog.limitOf(basicoConPacks, 'maxFotos')).toBe(3);
    expect(catalog.limitOf(basicoConPacks, 'reservasMes')).toBe(600);
  });

  test('1.000.000 es ilimitado: Infinity', () => {
    expect(catalog.limitOf({ plan: 'premium', addOns: sin }, 'maxPistas')).toBe(Infinity);
    expect(catalog.limitOf({ plan: 'premium', addOns: sin }, 'maxFotos')).toBe(30);
  });

  test('un fichero que no existe da un error que nombra el fichero', () => {
    const before = process.env.PRICING_FILE;
    process.env.PRICING_FILE = '/no/existe/PadelCloud.yml';
    try {
      jest.isolateModules(() => {
        expect(() => require('../../src/pricing/catalog').getCatalog()).toThrow(/No se pudo leer el pricing de \/no\/existe\/PadelCloud\.yml/);
      });
    } finally {
      if (before === undefined) delete process.env.PRICING_FILE;
      else process.env.PRICING_FILE = before;
    }
  });
});
