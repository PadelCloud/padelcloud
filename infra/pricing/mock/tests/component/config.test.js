const path = require('node:path');
const { loadConfig } = require('../../src/config');

describe('configuración', () => {
  test('sin variables de entorno usa los valores por defecto', () => {
    expect(loadConfig({})).toEqual({
      port: 5403,
      apiKey: '',
      down: false,
      pricingFile: path.join(__dirname, '..', '..', '..', 'PadelCloud.yml'),
    });
  });

  test('lee PORT, SPACE_API_KEY, MOCK_SPACE_DOWN y PRICING_FILE', () => {
    expect(loadConfig({ PORT: '6000', SPACE_API_KEY: 'org_dev', MOCK_SPACE_DOWN: 'true', PRICING_FILE: '/app/PadelCloud.yml' })).toEqual({
      port: 6000,
      apiKey: 'org_dev',
      down: true,
      pricingFile: '/app/PadelCloud.yml',
    });
  });

  test('MOCK_SPACE_DOWN distinto de true deja el mock funcionando', () => {
    expect(loadConfig({ MOCK_SPACE_DOWN: 'yes' }).down).toBe(false);
  });

  test('un PORT que no es un número da error al arrancar', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow('PORT');
  });
});
