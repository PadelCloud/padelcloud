const { createOpenWeatherClient, OpenWeatherError } = require('../../src/clients/openWeather');
const { register } = require('../../src/middlewares/metrics');

const SEVILLA = { lat: 37.3812, lng: -5.9712 };
const DT = 1_800_000_000;

const respuesta = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const prevision = (pop = 0.8) => respuesta({ list: [{ dt: DT, pop }] });

const clientes = [];
function crear(fetch, options = {}) {
  const cliente = createOpenWeatherClient({ apiKey: 'clave-secreta', url: 'http://tiempo.test', minIntervalMs: 0, fetch, ...options });
  clientes.push(cliente);
  return cliente;
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'info').mockImplementation(() => {});
});
afterEach(() => {
  clientes.splice(0).forEach(({ breaker }) => breaker.shutdown());
  jest.restoreAllMocks();
});

describe('Cliente de OpenWeather', () => {
  it('pide la previsión de las coordenadas y devuelve hora y probabilidad', async () => {
    const fetch = jest.fn().mockResolvedValue(prevision(0.8));

    const tramos = await crear(fetch).prevision(SEVILLA);

    expect(tramos).toEqual([{ hora: new Date(DT * 1000), probabilidad: 0.8 }]);
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe('http://tiempo.test/data/2.5/forecast');
    expect(Object.fromEntries(url.searchParams)).toEqual({ lat: '37.38', lon: '-5.97', cnt: '12', appid: 'clave-secreta' });
  });

  it('sin clave no llama a OpenWeather', async () => {
    const fetch = jest.fn();

    await expect(crear(fetch, { apiKey: '' }).prevision(SEVILLA)).rejects.toThrow(OpenWeatherError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['un 500', () => Promise.resolve(respuesta({}, 500)), 'OpenWeather respondió 500'],
    ['un fallo de red', () => Promise.reject(new TypeError('fetch failed: clave-secreta')), 'No se pudo leer'],
    ['un cuerpo que no es JSON', () => Promise.resolve({ ok: true, status: 200, json: async () => JSON.parse('<html>') }), 'No se pudo leer'],
    ['una respuesta sin list', () => Promise.resolve(respuesta({ cod: '200' })), 'Respuesta inesperada'],
    ['un tramo sin probabilidad', () => Promise.resolve(respuesta({ list: [{ dt: DT }] })), 'Respuesta inesperada'],
  ])('%s da OpenWeatherError sin mostrar la clave', async (_caso, fetch, mensaje) => {
    const err = await crear(fetch).prevision(SEVILLA).catch((e) => e);

    expect(err).toBeInstanceOf(OpenWeatherError);
    expect(err.message).toContain(mensaje);
    expect(err.message).not.toContain('clave-secreta');
  });

  it('corta la petición si OpenWeather no responde a tiempo', async () => {
    // Como el fetch real: no acaba hasta que se cancela la señal.
    const fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      const espera = setTimeout(() => {}, 5000);
      signal.addEventListener('abort', () => { clearTimeout(espera); reject(signal.reason); });
    });

    await expect(crear(fetch, { timeoutMs: 20 }).prevision(SEVILLA)).rejects.toThrow('no respondió a tiempo');
  });

  describe('caché', () => {
    it('dos consultas a la vez de la misma zona hacen una sola petición', async () => {
      const fetch = jest.fn().mockResolvedValue(prevision());
      const cliente = crear(fetch);

      await Promise.all([cliente.prevision(SEVILLA), cliente.prevision({ lat: 37.3809, lng: -5.9698 })]);

      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('otra zona hace otra petición', async () => {
      const fetch = jest.fn().mockResolvedValue(prevision());
      const cliente = crear(fetch);

      await cliente.prevision(SEVILLA);
      await cliente.prevision({ lat: 40.42, lng: -3.7 });

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('vuelve a pedirla cuando caduca', async () => {
      const fetch = jest.fn().mockResolvedValue(prevision());
      const cliente = crear(fetch, { cacheTtlMs: 0 });

      await cliente.prevision(SEVILLA);
      await cliente.prevision(SEVILLA);

      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('no guarda los fallos', async () => {
      const fetch = jest.fn().mockResolvedValueOnce(respuesta({}, 500)).mockResolvedValue(prevision());
      const cliente = crear(fetch);

      await expect(cliente.prevision(SEVILLA)).rejects.toThrow(OpenWeatherError);
      await expect(cliente.prevision(SEVILLA)).resolves.toHaveLength(1);
    });
  });

  it('el rate limit separa las peticiones', async () => {
    const horas = [];
    const fetch = async () => { horas.push(performance.now()); return prevision(); };
    const cliente = crear(fetch, { minIntervalMs: 100 });

    await Promise.all([cliente.prevision(SEVILLA), cliente.prevision({ lat: 40.42, lng: -3.7 })]);

    expect(horas[1] - horas[0]).toBeGreaterThanOrEqual(80);
  });

  describe('circuit breaker', () => {
    const breaker = { volumeThreshold: 2 };
    const fallar = (cliente) => cliente.prevision(SEVILLA).catch((err) => err);

    it.each([500, 429])('se abre con varios %i y deja de llamar', async (status) => {
      const fetch = jest.fn().mockResolvedValue(respuesta({}, status));
      const cliente = crear(fetch, { breaker });

      await fallar(cliente);
      await fallar(cliente);
      const err = await fallar(cliente);

      expect(err.message).toContain('circuito abierto');
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('no se abre por un 401: la clave está mal y esperar no lo arregla', async () => {
      const cliente = crear(jest.fn().mockResolvedValue(respuesta({}, 401)), { breaker });

      await fallar(cliente);
      await fallar(cliente);
      const err = await fallar(cliente);

      expect(err.message).toBe('OpenWeather respondió 401');
      expect(cliente.breaker.opened).toBe(false);
    });
  });

  it('expone las consultas y el estado del circuito en las métricas', async () => {
    await crear(jest.fn().mockResolvedValue(prevision())).prevision(SEVILLA);

    const metricas = await register.metrics();

    expect(metricas).toMatch(/openweather_consultas_total\{resultado="ok"\} \d+/);
    expect(metricas).toContain('openweather_circuito_estado 0');
  });
});
