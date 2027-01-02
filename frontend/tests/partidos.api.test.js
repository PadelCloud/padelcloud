import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { clubesDe, clubesPorId, misReservas, partidosApi, pistaDelPartido } = await import('../src/features/partidos/api.js');

const respuesta = (status, body, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers });
const llamadas = () => fetch.mock.calls.map(([url, { method, body }]) => ({ method, url, body: body && JSON.parse(body) }));
const PARTIDO = { id: 'p1', reservaId: 'r1', clubId: 'c1', organizadorId: 'a', nivelObjetivo: 3.5, jugadores: ['a', 'b', 'c', 'd'], estado: 'completo', resultado: [], inicio: '2027-01-05T10:00:00Z', datosJugadores: [{ jugadorId: 'a', nombre: 'Ana', nivel: 3.5 }] };

beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
afterEach(() => vi.unstubAllGlobals());

describe('partidos · cliente de la API', () => {
  it('abiertos: con nivel o sin él, y el total de X-Total-Count', async () => {
    fetch.mockImplementation(async () => respuesta(200, [PARTIDO], { 'X-Total-Count': '30' }));

    expect(await partidosApi.abiertos({ nivel: 3.5, limit: 12, offset: 12 })).toEqual({ items: [PARTIDO], total: 30 });
    await partidosApi.abiertos({ limit: 12, offset: 0 });

    expect(llamadas().map((l) => l.url)).toEqual([
      '/api/v1/partidos?abiertos=true&nivel=3.5&limit=12&offset=12',
      '/api/v1/partidos?abiertos=true&limit=12&offset=0',
    ]);
  });

  it('cancelar es un PUT con el partido entero, no un DELETE', async () => {
    fetch.mockResolvedValue(respuesta(200, PARTIDO));

    await partidosApi.cancelar(PARTIDO);

    const { reservaId, nivelObjetivo, jugadores, resultado } = PARTIDO;
    expect(llamadas()).toEqual([{ method: 'PUT', url: '/api/v1/partidos/p1', body: { reservaId, nivelObjetivo, jugadores, resultado, estado: 'cancelado' } }]);
  });

  it('el resultado manda los jugadores en el orden de las parejas y conserva el nivel', async () => {
    fetch.mockResolvedValue(respuesta(200, PARTIDO));
    const resultado = [{ pareja1: 6, pareja2: 3 }];

    await partidosApi.registrarResultado(PARTIDO, { jugadores: ['a', 'c', 'b', 'd'], resultado });

    expect(llamadas()[0].body).toEqual({ reservaId: 'r1', nivelObjetivo: 3.5, jugadores: ['a', 'c', 'b', 'd'], estado: 'jugado', resultado });
  });
});

describe('partidos · lecturas de otros servicios', () => {
  it('cada club se pide una vez; el que falla da null y se vuelve a pedir', async () => {
    fetch.mockResolvedValueOnce(respuesta(200, { nombre: 'Uno' })).mockResolvedValueOnce(respuesta(503, {}));
    expect(await clubesPorId(['c1', 'c2', 'c1'])).toMatchObject({ c1: { nombre: 'Uno' }, c2: null });

    fetch.mockResolvedValueOnce(respuesta(200, { nombre: 'Dos' }));
    expect(await clubesPorId(['c1', 'c2'])).toMatchObject({ c1: { nombre: 'Uno' }, c2: { nombre: 'Dos' } });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('para pintar una lista solo se piden sus clubes, nunca los jugadores', async () => {
    fetch.mockImplementation(async () => respuesta(200, { nombre: 'Tres' }));

    expect(await clubesDe([{ ...PARTIDO, clubId: 'c3' }, { ...PARTIDO, clubId: 'c3' }])).toMatchObject({ c3: { nombre: 'Tres' } });
    expect(llamadas().map((l) => l.url)).toEqual(['/api/v1/clubes/c3']);
  });

  it('con más de 100 reservas pide las últimas, que son las futuras', async () => {
    fetch.mockResolvedValueOnce(respuesta(200, [{ id: 'vieja' }], { 'X-Total-Count': '130' })).mockResolvedValueOnce(respuesta(200, [{ id: 'nueva' }]));

    expect(await misReservas()).toEqual([{ id: 'nueva' }]);
    expect(llamadas()[1].url).toBe('/api/v1/reservas?limit=100&offset=30');
  });

  it('sin permiso para ver la reserva (403), el partido se enseña sin pista', async () => {
    fetch.mockResolvedValue(respuesta(403, { error: 'FORBIDDEN' }));

    expect(await pistaDelPartido(PARTIDO)).toBeNull();
  });
});
