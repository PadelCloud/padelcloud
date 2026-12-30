import { beforeAll, describe, expect, it } from 'vitest';

// Un fichero aparte: el mock lee sus datos de localStorage al cargarse, y aquí se siembran más clubes de los
// que caben en una página (en vitest cada fichero carga sus módulos de cero).
const club = (i) => ({
  id: `6751a0c2e4b0a1b2c3d4${String(i).padStart(4, '0')}`,
  nombre: `Club ${i}`,
  direccion: `Calle ${i}, Sevilla`,
  geo: { lat: 37.38, lng: -5.98 },
  horario: [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '08:00', cierre: '23:00' }],
  fotos: [],
  adminId: `6751a0c2e4b0a1b2c3d5${String(i).padStart(4, '0')}`,
  plan: 'basico',
  addOns: {},
  altaEn: '2026-09-14T10:00:00.000Z',
  cambioPendiente: null,
});

const store = new Map([['padelcloud.mock.clubes', JSON.stringify({ clubs: Array.from({ length: 25 }, (_, i) => club(i + 1)), pistas: [] })]]);
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

let mockFetch;
beforeAll(async () => {
  ({ mockFetch } = await import('../src/api/mock.js'));
});

describe('mock de clubes con más de una página', () => {
  it('sin limit devuelve 20, como el backend, con el total en X-Total-Count', async () => {
    const res = await mockFetch('GET', '/api/v1/clubes', { headers: {} });
    const body = await res.json();
    expect(body).toHaveLength(20);
    expect(res.headers.get('X-Total-Count')).toBe('25');
    expect(body.at(-1).nombre).toBe('Club 20'); // orden numérico: «Club 2» antes que «Club 10»
  });
});
