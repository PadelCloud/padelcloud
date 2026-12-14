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

describe('Configuración · JWT_PUBLIC_KEY', () => {
  const original = process.env.JWT_PUBLIC_KEY;
  afterEach(() => {
    process.env.JWT_PUBLIC_KEY = original;
  });

  test('acepta la clave en una línea con \\n literales, como llega en producción', () => {
    process.env.JWT_PUBLIC_KEY = original.trim().replace(/\n/g, '\\n');

    expect(cargarConfig().jwt.publicKey.asymmetricKeyType).toBe('rsa');
  });

  test('no arranca sin JWT_PUBLIC_KEY', () => {
    delete process.env.JWT_PUBLIC_KEY;

    expect(cargarConfig).toThrow('Falta la variable de entorno JWT_PUBLIC_KEY');
  });

  test.each([
    ['entre comillas', `"${original}"`],
    ['cortada', original.slice(0, 120)],
    ['inventada', 'no-es-una-clave'],
  ])('no arranca con una clave %s', (_caso, valor) => {
    process.env.JWT_PUBLIC_KEY = valor;

    expect(cargarConfig).toThrow('JWT_PUBLIC_KEY no es una clave pública PEM válida');
  });
});
