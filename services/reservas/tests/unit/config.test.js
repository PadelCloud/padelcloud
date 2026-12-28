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

  it('OPENWEATHER_API_KEY es opcional y la URL tiene un valor por defecto', () => {
    expect(loadConfig(ENV).openWeather).toEqual({ apiKey: '', url: 'https://api.openweathermap.org' });
    expect(loadConfig({ ...ENV, OPENWEATHER_API_KEY: 'k', OPENWEATHER_URL: 'http://x' }).openWeather)
      .toEqual({ apiKey: 'k', url: 'http://x' });
  });

  it('sin variables de eventos, el job es cada hora y no hay broker', () => {
    expect(loadConfig(ENV)).toMatchObject({ rabbitmqUrl: '', lluviaCron: '0 * * * *' });
  });

  it.each(['MONGO_URL', 'JWT_PUBLIC_KEY'])('no arranca si falta %s', (name) => {
    const env = { ...ENV, [name]: undefined };

    expect(() => loadConfig(env)).toThrow(name);
  });
});
