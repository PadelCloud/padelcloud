// Catálogo del pricing (B7): lee infra/pricing/PadelCloud.yml, el mismo que tiene cargado SPACE.
const catalog = require('../../src/pricing/catalog');

const sin = { packPistas: 0, packReservas: 0 };

describe('catálogo del pricing', () => {
  test('tiene los planes y add-ons de PadelCloud.yml', () => {
    expect(catalog.planNames()).toEqual(['basico', 'pro', 'premium']);
    expect(catalog.addOnNames()).toEqual(['packPistas', 'packReservas']);
    expect(catalog.addOn('packPistas')).toEqual({ price: 9, availableFor: ['basico', 'pro'], extensions: { maxPistas: 2 }, min: 1, max: 10 });
  });

  test.each([
    [{ plan: 'basico', addOns: sin }, 0],
    [{ plan: 'pro', addOns: sin }, 29],
    [{ plan: 'premium', addOns: sin }, 59],
    [{ plan: 'pro', addOns: { packPistas: 0, packReservas: 1 } }, 44],
    [{ plan: 'basico', addOns: { packPistas: 2, packReservas: 1 } }, 33],
  ])('precio al mes de %o: %d €', (subscription, price) => {
    expect(catalog.monthlyPrice(subscription)).toBe(price);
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
