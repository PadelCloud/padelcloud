// Cliente de geocoding (A5) contra Nominatim, con el HTTP simulado. Formato de la respuesta:
// https://nominatim.org/release-docs/latest/api/Search/ (lista vacía si no encuentra nada; lat y lon como texto).
const NOMINATIM = process.env.GEOCODING_URL;
const DIRECCION = 'Avenida de Eduardo Dato 22, Sevilla';
const DAY_MS = 24 * 60 * 60 * 1000;
const GEOCODING_DOWN = [{ field: 'dependency', message: 'geocoding' }];

let geocoding;
let fetchMock;

const { metricValue } = require('../helpers/metrics');

// Cada test parte de un módulo nuevo: ni la caché, ni el breaker, ni el rate limit pasan de un test a otro.
function loadClient(env = {}) {
  jest.resetModules();
  Object.assign(process.env, env);
  geocoding = require('../../src/clients/geocoding');
}

const ORIGINAL_INTERVAL = process.env.GEOCODING_MIN_INTERVAL_MS;

beforeEach(() => {
  loadClient();
  fetchMock = jest.spyOn(globalThis, 'fetch');
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  process.env.GEOCODING_MIN_INTERVAL_MS = ORIGINAL_INTERVAL;
  jest.restoreAllMocks();
});

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const found = (lat = '37.3866611', lon = '-5.9741405') => json(200, [{ place_id: 1, lat, lon, display_name: DIRECCION }]);
const notFound = () => json(200, []);
const down = () => json(503, { error: 'Service unavailable' });

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1);
  return { url: new URL(url), headers: init.headers, signal: init.signal };
};

const expectAppError = async (promise, status, code) => {
  const err = await promise.catch((e) => e);
  expect(err).toMatchObject({ name: 'AppError', status, code });
  return err;
};

// Con temporizadores falsos (Bottleneck y el breaker esperan con setTimeout); vuelve a los reales aunque falle.
async function withFakeTimers(fn) {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
  try {
    await fn();
  } finally {
    jest.useRealTimers();
  }
}

const failTimes = async (times, status = 503) => {
  for (let i = 0; i < times; i += 1) await expectAppError(geocoding.geocode(`Calle ${i}, Sevilla`), status, expect.any(String));
};

describe('geocode', () => {
  test('devuelve las coordenadas de la primera coincidencia como números', async () => {
    fetchMock.mockResolvedValueOnce(found());

    await expect(geocoding.geocode(DIRECCION)).resolves.toEqual({ lat: 37.3866611, lng: -5.9741405 });
  });

  test('busca en /search de Nominatim la dirección, un solo resultado, en JSON y solo en España', async () => {
    fetchMock.mockResolvedValueOnce(found());

    await geocoding.geocode(DIRECCION);

    const { url } = lastCall();
    expect(`${url.origin}${url.pathname}`).toBe(`${NOMINATIM}/search`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: DIRECCION, format: 'jsonv2', limit: '1', countrycodes: 'es' });
  });

  test('se identifica con un User-Agent propio, como pide la política de uso de Nominatim', async () => {
    fetchMock.mockResolvedValueOnce(found());

    await geocoding.geocode(DIRECCION);

    expect(lastCall().headers['User-Agent']).toMatch(/^PadelCloud/);
  });

  test('una dirección que Nominatim no encuentra da 400 VALIDATION_ERROR en direccion', async () => {
    fetchMock.mockResolvedValueOnce(notFound());

    const err = await expectAppError(geocoding.geocode('Calle que no existe 999, Nada'), 400, 'VALIDATION_ERROR');
    expect(err.details).toEqual([{ field: 'direccion', message: expect.any(String) }]);
  });
});

describe('caché', () => {
  test('la segunda búsqueda de la misma dirección no llama a Nominatim', async () => {
    fetchMock.mockResolvedValueOnce(found());

    await geocoding.geocode(DIRECCION);
    await expect(geocoding.geocode(DIRECCION)).resolves.toEqual({ lat: 37.3866611, lng: -5.9741405 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('comparte entrada con la misma dirección escrita con otras mayúsculas o espacios', async () => {
    fetchMock.mockResolvedValueOnce(found());

    await geocoding.geocode(DIRECCION);
    await geocoding.geocode('  avenida de eduardo   DATO 22,  sevilla ');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('también guarda que una dirección no existe, para no repetir la consulta', async () => {
    fetchMock.mockResolvedValueOnce(notFound());

    await expectAppError(geocoding.geocode('Calle que no existe 999, Nada'), 400, 'VALIDATION_ERROR');
    await expectAppError(geocoding.geocode('Calle que no existe 999, Nada'), 400, 'VALIDATION_ERROR');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('una dirección encontrada caduca a los 30 días', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(0);
    fetchMock.mockImplementation(async () => found()); // un Response nuevo en cada llamada: su cuerpo solo se lee una vez

    await geocoding.geocode(DIRECCION);
    now.mockReturnValue(30 * DAY_MS - 1);
    await geocoding.geocode(DIRECCION);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    now.mockReturnValue(30 * DAY_MS);
    await geocoding.geocode(DIRECCION);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('una dirección no encontrada caduca al día, por si se añade al mapa', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(0);
    fetchMock.mockResolvedValueOnce(notFound()).mockResolvedValueOnce(found());

    await expectAppError(geocoding.geocode(DIRECCION), 400, 'VALIDATION_ERROR');
    now.mockReturnValue(DAY_MS);

    await expect(geocoding.geocode(DIRECCION)).resolves.toEqual({ lat: 37.3866611, lng: -5.9741405 });
  });

  test('no guarda un fallo de Nominatim: la siguiente búsqueda vuelve a llamar', async () => {
    fetchMock.mockResolvedValueOnce(down()).mockResolvedValueOnce(found());

    await expectAppError(geocoding.geocode(DIRECCION), 503, 'SERVICE_UNAVAILABLE');
    await expect(geocoding.geocode(DIRECCION)).resolves.toEqual({ lat: 37.3866611, lng: -5.9741405 });
  });

  test('quien cambia las coordenadas devueltas no cambia las de la caché', async () => {
    fetchMock.mockResolvedValueOnce(found());

    const geo = await geocoding.geocode(DIRECCION);
    geo.lat = 0;

    await expect(geocoding.geocode(DIRECCION)).resolves.toEqual({ lat: 37.3866611, lng: -5.9741405 });
  });
});

describe('Nominatim caído', () => {
  test('pasado 1,5 s sin respuesta da 503 SERVICE_UNAVAILABLE con la dependencia', async () => {
    const timeoutSpy = jest.spyOn(AbortSignal, 'timeout');
    fetchMock.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));

    const err = await expectAppError(geocoding.geocode(DIRECCION), 503, 'SERVICE_UNAVAILABLE');
    expect(err.details).toEqual(GEOCODING_DOWN);
    expect(lastCall().signal).toBeInstanceOf(AbortSignal);
    expect(timeoutSpy).toHaveBeenCalledWith(1500);
  });

  test.each([
    ['un 5xx', () => down()],
    ['un 429 (demasiadas peticiones)', () => json(429, { error: 'Too many requests' })],
  ])('%s da 503', async (_caso, response) => {
    fetchMock.mockResolvedValueOnce(response());

    const err = await expectAppError(geocoding.geocode(DIRECCION), 503, 'SERVICE_UNAVAILABLE');
    expect(err.details).toEqual(GEOCODING_DOWN);
  });

  test('un error de red da 503', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));

    await expectAppError(geocoding.geocode(DIRECCION), 503, 'SERVICE_UNAVAILABLE');
  });

  test('con el breaker abierto tras 5 fallos responde 503 sin llamar a Nominatim', async () => {
    fetchMock.mockImplementation(async () => down());
    await failTimes(5);
    fetchMock.mockClear();

    const err = await expectAppError(geocoding.geocode(DIRECCION), 503, 'SERVICE_UNAVAILABLE');
    expect(err.details).toEqual(GEOCODING_DOWN);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('pasados 30 s, si Nominatim vuelve a responder el breaker se cierra', async () => {
    // El rate limit también espera con setTimeout: hay que avanzar el reloj para que salga cada petición.
    const settle = async (promise) => {
      const result = promise.catch((err) => err);
      await jest.advanceTimersByTimeAsync(10);
      return result;
    };
    await withFakeTimers(async () => {
      loadClient();
      fetchMock.mockImplementation(async () => down());
      for (let i = 0; i < 5; i += 1) expect(await settle(geocoding.geocode(`Calle ${i}, Sevilla`))).toMatchObject({ status: 503 });

      await jest.advanceTimersByTimeAsync(30_000);
      fetchMock.mockImplementation(async () => found());

      expect(await settle(geocoding.geocode(DIRECCION))).toEqual({ lat: 37.3866611, lng: -5.9741405 });
      expect(await settle(geocoding.geocode('Calle Betis 41, Sevilla'))).toEqual({ lat: 37.3866611, lng: -5.9741405 });
      expect(fetchMock).toHaveBeenCalledTimes(7);
    });
  });

  test.each([
    ['un 403 (Nominatim nos ha bloqueado)', () => json(403, { error: 'Access blocked' })],
    ['un 200 que no es JSON (GEOCODING_URL apuntando a otra web)', () => new Response('<!DOCTYPE html>', { status: 200 })],
    ['un 200 que no es una lista', () => json(200, { error: 'Unable to geocode' })],
    ['una coincidencia sin coordenadas', () => json(200, [{ place_id: 1, lat: 'x' }])],
  ])('%s da 500 INTERNAL_ERROR, con el detalle en el log, y no abre el breaker', async (_caso, response) => {
    fetchMock.mockImplementation(async () => response());

    await failTimes(10, 500);
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Geocoding'));
  });
});

describe('rate limit', () => {
  // Con temporizadores falsos: medir el tiempo real fallaba a veces con relojes de poca resolución
  // (Windows avanza Date.now a saltos de ~15,6 ms y el margen era de 10 ms).
  test('la siguiente búsqueda espera a que pase el intervalo configurado desde la anterior', async () => {
    await withFakeTimers(async () => {
      loadClient({ GEOCODING_MIN_INTERVAL_MS: '200' });
      const llamadas = [];
      fetchMock.mockImplementation(async () => {
        llamadas.push(Date.now());
        return found();
      });

      // Bottleneck lanza cada búsqueda con temporizadores propios: hay que avanzar el reloj para que salga.
      const primera = geocoding.geocode(DIRECCION);
      await jest.advanceTimersByTimeAsync(10);
      await primera;
      const segunda = geocoding.geocode('Calle Betis 41, Sevilla');
      await jest.advanceTimersByTimeAsync(llamadas[0] + 190 - Date.now());
      expect(llamadas).toHaveLength(1);

      await jest.advanceTimersByTimeAsync(20);
      await segunda;
      expect(llamadas).toHaveLength(2);
      expect(llamadas[1] - llamadas[0]).toBeGreaterThanOrEqual(190);
    });
  });

  // Sin cola: una búsqueda tarda como mucho el intervalo más el timeout (1 s + 1,5 s), por debajo
  // de los 3 s que espera el gateway antes de cortar la petición.
  test('con otra búsqueda en curso, descarta la nueva en el acto con 503 sin llamar a Nominatim', async () => {
    let responder;
    fetchMock
      .mockImplementation(async () => found())
      .mockImplementationOnce(() => new Promise((resolve) => { responder = resolve; }));

    const enCurso = geocoding.geocode(DIRECCION);
    const err = await expectAppError(geocoding.geocode('Calle Betis 41, Sevilla'), 503, 'SERVICE_UNAVAILABLE');
    expect(err.details).toEqual(GEOCODING_DOWN);
    // El rate limit lanza la búsqueda con un setTimeout: se espera a que llegue a fetch.
    while (!responder) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    responder(found());
    await expect(enCurso).resolves.toEqual({ lat: 37.3866611, lng: -5.9741405 });
    await expect(geocoding.geocode('Calle Nueva 1, Sevilla')).resolves.toBeDefined();
  });

  test('las búsquedas descartadas no cuentan como aciertos para el breaker', async () => {
    loadClient({ GEOCODING_MIN_INTERVAL_MS: '200' }); // con un intervalo de verdad, la ráfaga no cabe
    fetchMock.mockImplementation(async () => down());
    // Cada ronda: ráfagas de 10 búsquedas a la vez; las que no entran se descartan. Si contaran como
    // aciertos, los fallos nunca pasarían del 50 % y el breaker no se abriría.
    for (let ronda = 0; ronda < 5; ronda += 1) {
      await Promise.allSettled(Array.from({ length: 10 }, (_, i) => geocoding.geocode(`Calle ${ronda}-${i}, Sevilla`)));
    }
    fetchMock.mockClear();

    await expectAppError(geocoding.geocode(DIRECCION), 503, 'SERVICE_UNAVAILABLE');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// A8: métricas para el panel de Grafana de clubes. Cada test carga módulos nuevos, así que los
// contadores empiezan en 0.
describe('métricas', () => {
  const cache = (resultado) => metricValue('cache_consultas_total', { cache: 'geocoding', resultado });
  const llamadas = (resultado) => metricValue('dependencia_llamadas_total', { dependencia: 'geocoding', resultado });
  const circuito = () => metricValue('circuito_estado', { dependencia: 'geocoding' });

  test('cuenta los aciertos y los fallos de la caché', async () => {
    fetchMock.mockResolvedValue(found());

    await geocoding.geocode(DIRECCION);
    await geocoding.geocode(DIRECCION);
    await geocoding.geocode(DIRECCION.toUpperCase());

    expect(await cache('fallo')).toBe(1);
    expect(await cache('acierto')).toBe(2);
  });

  test('cuenta cada búsqueda en Nominatim por resultado: encontrada, no encontrada, caída o error', async () => {
    fetchMock
      .mockResolvedValueOnce(found())
      .mockResolvedValueOnce(notFound())
      .mockResolvedValueOnce(down())
      .mockResolvedValueOnce(json(403, { error: 'Access blocked' }));

    await geocoding.geocode('Calle 1, Sevilla');
    await geocoding.geocode('Calle 2, Sevilla').catch(() => {});
    await geocoding.geocode('Calle 3, Sevilla').catch(() => {});
    await geocoding.geocode('Calle 4, Sevilla').catch(() => {});

    expect(await llamadas('encontrada')).toBe(1);
    expect(await llamadas('no_encontrada')).toBe(1);
    expect(await llamadas('caida')).toBe(1);
    expect(await llamadas('error')).toBe(1);
  });

  test('un acierto de la caché no cuenta como búsqueda en Nominatim', async () => {
    fetchMock.mockResolvedValue(found());

    await geocoding.geocode(DIRECCION);
    await geocoding.geocode(DIRECCION);

    expect(await llamadas('encontrada')).toBe(1);
  });

  test('con el breaker abierto cuenta la búsqueda como rechazada', async () => {
    fetchMock.mockImplementation(async () => down());
    await failTimes(5);

    await geocoding.geocode(DIRECCION).catch(() => {});

    expect(await llamadas('caida')).toBe(5);
    expect(await llamadas('rechazada')).toBe(1);
  });

  test('con otra búsqueda en curso cuenta la nueva como descartada', async () => {
    let responder;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { responder = resolve; }));

    const enCurso = geocoding.geocode(DIRECCION);
    await geocoding.geocode('Calle Betis 41, Sevilla').catch(() => {});
    while (!responder) await new Promise((resolve) => setTimeout(resolve, 5));
    responder(found());
    await enCurso;

    expect(await llamadas('descartada')).toBe(1);
    expect(await llamadas('encontrada')).toBe(1);
  });

  test('el estado del circuito vale 0 cerrado y 2 al abrirse', async () => {
    expect(await circuito()).toBe(0);
    fetchMock.mockImplementation(async () => down());

    await failTimes(5);

    expect(await circuito()).toBe(2);
  });

  test('mide la duración de cada búsqueda en Nominatim, también de las que fallan', async () => {
    const count = () => metricValue('dependencia_duracion_segundos_count', { dependencia: 'geocoding' });
    fetchMock.mockResolvedValueOnce(found()).mockResolvedValueOnce(down());

    await geocoding.geocode(DIRECCION);
    await geocoding.geocode(DIRECCION);
    await geocoding.geocode('Calle Betis 41, Sevilla').catch(() => {});

    expect(await count()).toBe(2);
  });
});
