import { describe, expect, it } from 'vitest';
import { ajusteNivel, fueraDeNivel, NIVELES, rangoNivel, rangoTexto } from '../src/features/partidos/nivel.js';
import { agruparMios, datosJugador, motivoNoUnirse, nombreJugador, nombresPareja, puedeCancelar, puedeRegistrarResultado, puedeSalir, reservasParaAbrir } from '../src/features/partidos/partido.js';

const AHORA = new Date('2027-01-05T12:00:00Z');
const ANTES = '2027-01-05T10:00:00Z';
const DESPUES = '2027-01-06T10:00:00Z';
const ORGANIZA = { sub: 'org', rol: 'jugador' };
const JUEGA = { sub: 'b', rol: 'jugador' };
const OTRO = { sub: 'z', rol: 'jugador' };
const ADMIN = { sub: 'adm', rol: 'admin_club', clubId: 'c1' };
const OTRO_ADMIN = { sub: 'adm2', rol: 'admin_club', clubId: 'c2' };
const partido = (cambios = {}) => ({ id: 'p', clubId: 'c1', organizadorId: 'org', torneoId: null, jugadores: ['org', 'b'], estado: 'abierto', inicio: DESPUES, resultado: [], ...cambios });
const completo = (cambios) => partido({ jugadores: ['org', 'b', 'c', 'd'], estado: 'completo', ...cambios });

describe('partidos · nombre y nivel de los jugadores', () => {
  const p = partido({ datosJugadores: [{ jugadorId: 'org', nombre: 'Ana Ruiz', nivel: 3.5 }, { jugadorId: 'b', nombre: null, nivel: null }] });

  it('salen de datosJugadores, sin pedirlos a Jugadores', () => {
    expect(datosJugador(p, 'org')).toMatchObject({ nombre: 'Ana Ruiz', nivel: 3.5 });
    expect(nombreJugador(p, 'org')).toBe('Ana Ruiz');
  });

  it('a quien no tiene nombre se le llama «Jugador»', () => {
    expect(nombreJugador(p, 'b')).toBe('Jugador');
    expect(nombresPareja(p.jugadores, (id) => nombreJugador(p, id))).toBe('Ana y Jugador');
  });

  it('un partido sin datosJugadores o con un id que no está no rompe la pantalla', () => {
    expect(nombreJugador(partido(), 'org')).toBe('Jugador');
    expect(datosJugador(p, 'z')).toEqual({ jugadorId: 'z', nombre: null, nivel: null });
  });
});

describe('partidos · nivel', () => {
  it('los niveles van de 1 a 7 de medio en medio', () => {
    expect(NIVELES).toHaveLength(13);
    expect([NIVELES[0], NIVELES[1], NIVELES.at(-1)]).toEqual([1, 1.5, 7]);
  });

  it('el rango es ± 0,5 y no se sale de la escala', () => {
    expect(rangoNivel(3.5)).toEqual({ min: 3, max: 4 });
    expect(rangoNivel(2.2)).toEqual({ min: 1.7, max: 2.7 });
    expect(rangoNivel(7)).toEqual({ min: 6.5, max: 7 });
    expect(rangoTexto(3)).toBe('2,5 a 3,5');
  });

  it.each([
    [undefined, 3.5, 'libre'],
    [3, 3.5, 'encaja'],
    [4, 3.5, 'encaja'],
    [2.7, 2.2, 'encaja'],
    [4.1, 3.5, 'encima'],
    [2.9, 3.5, 'debajo'],
    [3.5, undefined, 'desconocido'],
  ])('partido de nivel %s para un jugador de %s: %s', (objetivo, nivel, esperado) => {
    expect(ajusteNivel(objetivo, nivel)).toBe(esperado);
    expect(fueraDeNivel(objetivo, nivel)).toBe(['encima', 'debajo'].includes(esperado));
  });
});

describe('partidos · qué puede hacer cada uno', () => {
  it.each([
    ['puede intentarlo', partido(), OTRO, 3.5, null],
    ['un admin no juega', partido(), ADMIN, undefined, 'rol'],
    ['ya está dentro', partido(), JUEGA, 3.5, 'dentro'],
    ['es de torneo', partido({ torneoId: 't' }), OTRO, 3.5, 'torneo'],
    ['está completo', completo(), OTRO, 3.5, 'completo'],
    ['está cancelado', partido({ estado: 'cancelado' }), OTRO, 3.5, 'cerrado'],
    ['está aplazado', partido({ estado: 'aplazado' }), OTRO, 3.5, 'cerrado'],
    ['ya ha empezado', partido({ inicio: ANTES }), OTRO, 3.5, 'empezado'],
    ['pide otro nivel', partido({ nivelObjetivo: 5 }), OTRO, 3.5, 'nivel'],
    ['si no sabemos su nivel, decide el servicio', partido({ nivelObjetivo: 5 }), OTRO, undefined, null],
  ])('unirse: %s', (_caso, p, user, nivel, esperado) => {
    expect(motivoNoUnirse(p, user, nivel, AHORA)).toBe(esperado);
  });

  it('se sale quien juega y no organiza, antes de empezar', () => {
    expect(puedeSalir(partido(), JUEGA, AHORA)).toBe(true);
    expect(puedeSalir(partido(), ORGANIZA, AHORA)).toBe(false);
    expect(puedeSalir(partido(), OTRO, AHORA)).toBe(false);
    expect(puedeSalir(completo({ inicio: ANTES }), JUEGA, AHORA)).toBe(false);
    expect(puedeSalir(completo({ inicio: ANTES, estado: 'aplazado' }), JUEGA, AHORA)).toBe(true);
  });

  it('cancela el organizador o el club del partido, antes de empezar', () => {
    expect([ORGANIZA, ADMIN, JUEGA, OTRO_ADMIN].map((u) => puedeCancelar(partido(), u, AHORA))).toEqual([true, true, false, false]);
    expect(puedeCancelar(partido({ inicio: ANTES }), ORGANIZA, AHORA)).toBe(false);
    expect(puedeCancelar(partido({ inicio: ANTES, estado: 'aplazado' }), ORGANIZA, AHORA)).toBe(true);
    expect(puedeCancelar(partido({ estado: 'jugado' }), ORGANIZA, AHORA)).toBe(false);
  });

  it('registra el resultado el organizador o el club, con el partido completo y empezado', () => {
    const empezado = completo({ inicio: ANTES });

    expect([ORGANIZA, ADMIN, JUEGA, OTRO_ADMIN].map((u) => puedeRegistrarResultado(empezado, u, AHORA))).toEqual([true, true, false, false]);
    expect(puedeRegistrarResultado(completo(), ORGANIZA, AHORA)).toBe(false);
    expect(puedeRegistrarResultado(partido({ inicio: ANTES }), ORGANIZA, AHORA)).toBe(false);
  });
});

describe('partidos · listas', () => {
  it('solo se abre un partido desde una reserva mía, confirmada, sin empezar y sin abrir', () => {
    const reserva = (id, cambios = {}) => ({ id, jugadorId: 'org', estado: 'confirmada', abierta: false, inicio: DESPUES, ...cambios });
    const reservas = [
      reserva('tarde', { inicio: '2027-01-08T10:00:00Z' }),
      reserva('pronto'),
      reserva('ajena', { jugadorId: 'b' }),
      reserva('cancelada', { estado: 'cancelada' }),
      reserva('lluvia', { estado: 'cancelada_lluvia' }),
      reserva('abierta', { abierta: true }),
      reserva('pasada', { inicio: ANTES }),
    ];

    expect(reservasParaAbrir(reservas, 'org', AHORA).map((r) => r.id)).toEqual(['pronto', 'tarde']);
  });

  it('reparte mis partidos en bloques', () => {
    const grupos = agruparMios([
      completo({ id: 'sin-resultado', inicio: ANTES }),
      partido({ id: 'luego', inicio: '2027-01-08T10:00:00Z' }),
      completo({ id: 'antes' }),
      partido({ id: 'no-se-lleno', inicio: ANTES }),
      completo({ id: 'jugado', estado: 'jugado', inicio: '2027-01-01T10:00:00Z' }),
      partido({ id: 'cancelado', estado: 'cancelado' }),
      partido({ id: 'aplazado', estado: 'aplazado', inicio: ANTES }),
    ], AHORA);
    const ids = Object.fromEntries(Object.entries(grupos).map(([k, v]) => [k, v.map((p) => p.id)]));

    expect(ids).toEqual({
      sinResultado: ['sin-resultado'],
      proximos: ['antes', 'luego'],
      aplazados: ['aplazado'],
      anteriores: ['cancelado', 'no-se-lleno', 'jugado'],
    });
  });
});
