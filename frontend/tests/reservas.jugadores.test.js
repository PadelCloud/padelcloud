import { beforeEach, describe, expect, it } from 'vitest';
import { filtrarPorNombre, normalizar, quienJuega } from '../src/features/reservas/jugadores.js';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const { default: rutas } = await import('../src/features/reservas/mocks.js');

const KEY = 'padelcloud.mock.reservas';
const YO = { sub: '6751a0c2e4b0a1b2c3d4e600', nombre: 'Yo Mismo', rol: 'jugador' };
const PABLO = '6751a0c2e4b0a1b2c3d4e6a1';
const ANA = '6751a0c2e4b0a1b2c3d4e6a3';
const enHoras = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const ruta = (method, path) => rutas.find((r) => r.method === method && r.path === path).handler;
const anadir = (id, jugadorId, user = YO) => ruta('POST', '/reservas/:id/jugadores')({ params: { id }, body: { jugadorId }, user });
const quitar = (id, jugadorId, user = YO) => ruta('DELETE', '/reservas/:id/jugadores/:jugadorId')({ params: { id, jugadorId }, user });

function guardar(...reservas) {
  store.set(KEY, JSON.stringify({ items: reservas, seededFor: [YO.sub] }));
}
const reserva = (cambios = {}) => ({
  id: 'r1', clubId: 'c1', pistaId: 'p1', jugadorId: YO.sub, jugadores: [YO.sub], inicio: enHoras(24), fin: enHoras(25), estado: 'confirmada', abierta: false, ...cambios,
});
const error = (fn) => {
  try {
    fn();
  } catch (e) {
    return { status: e.status, ...e.body };
  }
  throw new Error('no ha fallado');
};

describe('reservas · jugadores', () => {
  it('normalizar quita tildes y mayúsculas', () => {
    expect(normalizar('Carlos ÁLVAREZ')).toBe('carlos alvarez');
  });

  it('filtrarPorNombre busca por parte del nombre, sin tildes; vacío devuelve todos', () => {
    const lista = [{ nombre: 'Carlos Álvarez' }, { nombre: 'Ana Romero' }];

    expect(filtrarPorNombre(lista, ' alva ')).toEqual([{ nombre: 'Carlos Álvarez' }]);
    expect(filtrarPorNombre(lista, '')).toEqual(lista);
  });

  it('quienJuega nombra a los que conoce y cuenta al resto', () => {
    expect(quienJuega([])).toBe('Solo tú');
    expect(quienJuega(['a'], { a: 'Pablo Ortega' })).toBe('Tú y Pablo');
    expect(quienJuega(['a', 'b'], { a: 'Pablo Ortega', b: 'Ana Romero' })).toBe('Tú, Pablo y Ana');
    expect(quienJuega(['a', 'b', 'c'], { a: 'Pablo Ortega' })).toBe('Tú, Pablo y 2 jugadores más');
    expect(quienJuega(['a'])).toBe('Tú y 1 jugador más');
  });
});

describe('mock · GET /jugadores', () => {
  it('filtra por ciudad sin tildes y da el total en X-Total-Count', () => {
    const { body, headers } = ruta('GET', '/jugadores')({ query: { ciudad: 'cadiz' }, user: YO });

    expect(body.map((j) => j.nombre)).toEqual(['Carlos Álvarez']);
    expect(headers['X-Total-Count']).toBe('1');
  });
});

describe('mock · POST /reservas/:id/jugadores', () => {
  beforeEach(() => store.clear());

  it('el creador añade a un jugador: 201 y Location', () => {
    guardar(reserva());

    const out = anadir('r1', PABLO);

    expect(out.status).toBe(201);
    expect(out.headers.Location).toBe(`/api/v1/reservas/r1/jugadores/${PABLO}`);
    expect(out.body.jugadores).toEqual([YO.sub, PABLO]);
  });

  it.each([
    ['403 si no es el creador', reserva(), PABLO, { ...YO, sub: ANA }, 403, 'FORBIDDEN'],
    ['409 si ya está dentro', reserva({ jugadores: [YO.sub, PABLO] }), PABLO, YO, 409, 'CONFLICT'],
    ['409 si está llena', reserva({ jugadores: [YO.sub, 'a'.repeat(24), 'b'.repeat(24), 'c'.repeat(24)] }), PABLO, YO, 409, 'CONFLICT'],
    ['409 si está cancelada', reserva({ estado: 'cancelada' }), PABLO, YO, 409, 'INVALID_STATE'],
    ['409 si ya ha empezado', reserva({ inicio: enHoras(-1), fin: enHoras(1) }), PABLO, YO, 409, 'INVALID_STATE'],
    ['400 si el id no es válido', reserva(), 'pablo', YO, 400, 'VALIDATION_ERROR'],
  ])('%s', (_caso, r, jugadorId, user, status, codigo) => {
    guardar(r);

    expect(error(() => anadir('r1', jugadorId, user))).toMatchObject({ status, error: codigo });
  });

  it('409 si el jugador tiene otra reserva confirmada a esa hora', () => {
    guardar(reserva(), reserva({ id: 'r2', pistaId: 'p2', jugadorId: PABLO, jugadores: [PABLO] }));

    expect(error(() => anadir('r1', PABLO))).toMatchObject({ status: 409, message: 'El jugador ya tiene otra reserva a esa hora' });
  });
});

describe('mock · DELETE /reservas/:id/jugadores/:jugadorId', () => {
  beforeEach(() => store.clear());
  const conTres = () => reserva({ jugadores: [YO.sub, PABLO, ANA] });
  const jugadores = () => JSON.parse(store.get(KEY)).items[0].jugadores;

  it('el creador quita a otro: 204', () => {
    guardar(conTres());

    expect(quitar('r1', PABLO).status).toBe(204);
    expect(jugadores()).toEqual([YO.sub, ANA]);
  });

  it('un jugador se sale: 204', () => {
    guardar(conTres());

    expect(quitar('r1', ANA, { ...YO, sub: ANA }).status).toBe(204);
  });

  it.each([
    ['403 si un jugador quita a otro', PABLO, { ...YO, sub: ANA }, 403, 'FORBIDDEN'],
    ['409 si el creador intenta salirse', YO.sub, YO, 409, 'CONFLICT'],
    ['404 si no está en la reserva', 'd'.repeat(24), YO, 404, 'NOT_FOUND'],
  ])('%s', (_caso, jugadorId, user, status, codigo) => {
    guardar(conTres());

    expect(error(() => quitar('r1', jugadorId, user))).toMatchObject({ status, error: codigo });
  });
});
