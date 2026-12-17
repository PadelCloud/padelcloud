const TtlCache = require('../../src/cache/ttlCache');

const HOUR_MS = 60 * 60 * 1000;

let now;
beforeEach(() => {
  now = jest.spyOn(Date, 'now').mockReturnValue(0);
});
afterEach(() => jest.restoreAllMocks());

describe('TtlCache', () => {
  test('devuelve lo guardado y undefined si no está', () => {
    const cache = new TtlCache({ maxEntries: 10 });
    cache.set('a', { lat: 1 }, HOUR_MS);

    expect(cache.get('a')).toEqual({ lat: 1 });
    expect(cache.get('b')).toBeUndefined();
  });

  test('distingue un null guardado de una clave que no está', () => {
    const cache = new TtlCache({ maxEntries: 10 });
    cache.set('a', null, HOUR_MS);

    expect(cache.get('a')).toBeNull();
  });

  test('una entrada caduca cuando pasa su tiempo', () => {
    const cache = new TtlCache({ maxEntries: 10 });
    cache.set('a', 1, HOUR_MS);

    now.mockReturnValue(HOUR_MS - 1);
    expect(cache.get('a')).toBe(1);
    now.mockReturnValue(HOUR_MS);
    expect(cache.get('a')).toBeUndefined();
  });

  test('al llenarse saca la entrada que lleva más tiempo sin usarse', () => {
    const cache = new TtlCache({ maxEntries: 2 });
    cache.set('a', 1, HOUR_MS);
    cache.set('b', 2, HOUR_MS);
    cache.get('a');

    cache.set('c', 3, HOUR_MS);

    expect(cache.get('a')).toBe(1);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('c')).toBe(3);
  });

  test('clear vacía todas las entradas', () => {
    const cache = new TtlCache({ maxEntries: 10 });
    cache.set('a', 1, HOUR_MS);
    cache.set('b', 2, HOUR_MS);

    cache.clear();

    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBeUndefined();
  });
});
