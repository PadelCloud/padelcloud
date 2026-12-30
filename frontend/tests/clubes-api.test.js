import { afterEach, describe, expect, it, vi } from 'vitest';
import { clubesApi } from '../src/features/clubes/api.js';

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const respond = (body, total) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json', ...(total === undefined ? {} : { 'X-Total-Count': String(total) }) } });

const urlOf = (fetch, i) => new URL(fetch.mock.calls[i][0], 'http://x');
const pistas = (n, desde = 0) => Array.from({ length: n }, (_, i) => ({ id: String(desde + i) }));

afterEach(() => vi.unstubAllGlobals());

// El backend pagina los listados (comunicacion.md §2): ?limit= (20 por defecto, máximo 100), ?offset= y X-Total-Count.
describe('clubesApi.list (clubes)', () => {
  it('pide la página indicada y devuelve el total de X-Total-Count', async () => {
    const fetch = vi.fn().mockResolvedValue(respond([{ id: '1' }], 41));
    vi.stubGlobal('fetch', fetch);
    const res = await clubesApi.list({ q: 'triana', limit: 20, offset: 40 });
    expect(res).toEqual({ items: [{ id: '1' }], total: 41 });
    const url = urlOf(fetch, 0);
    expect(url.pathname).toBe('/api/v1/clubes');
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'triana', limit: '20', offset: '40' });
  });

  it('manda cerca como lat,lng con 5 decimales', async () => {
    const fetch = vi.fn().mockResolvedValue(respond([], 0));
    vi.stubGlobal('fetch', fetch);
    await clubesApi.list({ cerca: { lat: 37.3826123, lng: -6.0040456 } });
    expect(urlOf(fetch, 0).searchParams.get('cerca')).toBe('37.38261,-6.00405');
  });
});

describe('clubesApi.pistas (clubes)', () => {
  it('junta todas las páginas aunque el club tenga más pistas de las que caben en una', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(respond(pistas(100), 130))
      .mockResolvedValueOnce(respond(pistas(30, 100), 130));
    vi.stubGlobal('fetch', fetch);
    const res = await clubesApi.pistas('c1');
    expect(res).toHaveLength(130);
    expect(res.at(-1)).toEqual({ id: '129' });
    expect(Object.fromEntries(urlOf(fetch, 0).searchParams)).toEqual({ limit: '100', offset: '0' });
    expect(Object.fromEntries(urlOf(fetch, 1).searchParams)).toEqual({ limit: '100', offset: '100' });
  });

  it('con una sola página hace una sola petición', async () => {
    const fetch = vi.fn().mockResolvedValue(respond(pistas(3), 3));
    vi.stubGlobal('fetch', fetch);
    expect(await clubesApi.pistas('c1')).toHaveLength(3);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('para si una página llega vacía aunque el total diga que hay más (se borraron pistas entre medias)', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(respond(pistas(100), 150))
      .mockResolvedValueOnce(respond([], 100));
    vi.stubGlobal('fetch', fetch);
    expect(await clubesApi.pistas('c1')).toHaveLength(100);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
