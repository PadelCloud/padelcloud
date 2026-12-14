const cargarConfig = () => {
  let config;
  jest.isolateModules(() => {
    config = require('../../src/config');
  });
  return config;
};

describe('Configuración', () => {
  const original = process.env.INTERNAL_KEY;
  afterEach(() => {
    process.env.INTERNAL_KEY = original;
  });

  test('lee INTERNAL_KEY del entorno', () => {
    process.env.INTERNAL_KEY = 'clave-compartida';

    expect(cargarConfig().internalKey).toBe('clave-compartida');
  });

  test('no arranca sin INTERNAL_KEY', () => {
    delete process.env.INTERNAL_KEY;

    expect(cargarConfig).toThrow('Falta la variable de entorno INTERNAL_KEY');
  });
});
