import { beforeAll, describe, expect, it } from 'vitest';

// El modo mock imita al backend de clubes (services/clubes): paginación con X-Total-Count y destacado según el plan.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

let mockFetch;
beforeAll(async () => {
  ({ mockFetch } = await import('../src/api/mock.js'));
});

const get = async (path) => {
  const res = await mockFetch('GET', `/api/v1${path}`, { headers: {} });
  return { status: res.status, total: Number(res.headers.get('X-Total-Count')), body: await res.json() };
};

describe('mock de clubes', () => {
  it('pagina el listado con limit y offset y da el total', async () => {
    const todos = await get('/clubes');
    const pagina = await get('/clubes?limit=2&offset=1');
    expect(pagina.status).toBe(200);
    expect(pagina.total).toBe(todos.total);
    expect(pagina.body.map((c) => c.id)).toEqual(todos.body.slice(1, 3).map((c) => c.id));
  });

  it('sin limit devuelve 20 como mucho, como el backend', async () => {
    expect((await get('/clubes')).body.length).toBeLessThanOrEqual(20);
  });

  it('rechaza un limit fuera de rango', async () => {
    const res = await get('/clubes?limit=500');
    expect(res.status).toBe(400);
    expect(res.body.details[0].field).toBe('limit');
  });

  it('marca como destacados a los Premium también sin ?cerca=', async () => {
    const { body } = await get('/clubes');
    expect(body.filter((c) => c.destacado).map((c) => c.plan)).toEqual(['premium']);
  });

  it('pagina las pistas de un club, ordenadas por nombre como el backend', async () => {
    const [club] = (await get('/clubes?q=guadalquivir')).body;
    const pagina = await get(`/clubes/${club.id}/pistas?limit=2&offset=2`);
    expect(pagina.total).toBe(6);
    expect(pagina.body.map((p) => p.nombre)).toEqual(['Pista 2', 'Pista 3']);
  });
});
