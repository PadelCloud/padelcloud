const { loadConfig } = require('../../src/config/load');

const ENV = { MONGO_URL: 'mongodb://localhost:27017/reservas', JWT_PUBLIC_KEY: 'linea1\\nlinea2' };

describe('loadConfig', () => {
  it('convierte los \\n escritos de la clave pública en saltos de línea reales', () => {
    expect(loadConfig(ENV).jwtPublicKey).toBe('linea1\nlinea2');
  });

  it('INTERNAL_KEY es opcional: sin ella queda vacía (nadie se une por su cuenta)', () => {
    expect(loadConfig(ENV).internalKey).toBe('');
    expect(loadConfig({ ...ENV, INTERNAL_KEY: 'clave' }).internalKey).toBe('clave');
  });

  it.each(['MONGO_URL', 'JWT_PUBLIC_KEY'])('no arranca si falta %s', (name) => {
    const env = { ...ENV, [name]: undefined };

    expect(() => loadConfig(env)).toThrow(name);
  });
});
