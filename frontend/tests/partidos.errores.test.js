import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api/errors.js';
import { errorAlAbrir, errorAlDejarlo, errorAlRegistrar, errorAlUnirse, esCaida, traducir } from '../src/features/partidos/errores.js';

const error = (status, code, message = 'Mensaje del servidor', details) => new ApiError(status, { error: code, message, details, requestId: 'r1' });
const caido = (dependencia) => error(503, 'SERVICE_UNAVAILABLE', `El servicio de ${dependencia} no está disponible`, [{ field: 'dependency', message: dependencia }]);
const partido = (cambios = {}) => ({ jugadores: ['a'], estado: 'abierto', ...cambios });
const alUnirse = (err, cambios, nivel = 3.5) => errorAlUnirse(err, { partido: partido(cambios), nivel, userId: 'yo' });

describe('partidos · servicio caído', () => {
  it.each([
    ['partidos', /partidos no están disponibles/],
    ['reservas', /reservas no están disponibles/],
    ['space', /plan de los clubes/],
    ['otro', /no responde/],
  ])('%s: lo explica sin nombres internos y deja reintentar (503)', (dependencia, mensaje) => {
    const err = traducir(caido(dependencia));

    expect(err).toMatchObject({ status: 503, requestId: 'r1', details: [] });
    expect(err.message).toMatch(mensaje);
  });

  it('un 502 o 504 de nginx no enseña su HTML', () => {
    const err = traducir(new ApiError(504, { message: '<html>504 Gateway Time-out</html>' }));

    expect(err.status).toBe(503);
    expect(err.message).not.toContain('<');
  });

  it('deja el 503 que Partidos escribe para el usuario', () => {
    const err = error(503, 'SERVICE_UNAVAILABLE', 'Todavía no tenemos tu nivel, inténtalo en unos minutos');

    expect(traducir(err)).toBe(err);
  });

  it('esCaida: sin red, 502, 503 y 504', () => {
    expect([0, 502, 503, 504, 500, 403].map((s) => esCaida(new ApiError(s)))).toEqual([true, true, true, true, false, false]);
  });
});

describe('partidos · errores al unirse', () => {
  const conflicto = (message) => error(409, 'CONFLICT', message);

  it.each([
    ['se ha llenado', conflicto('El partido ya está completo'), { estado: 'completo' }, /se acaba de llenar/],
    ['ya estaba dentro', conflicto('Ya estás en este partido'), { jugadores: ['a', 'yo'] }, /Ya estás/],
    ['tiene otra reserva', conflicto('El jugador ya tiene otra reserva a esa hora'), {}, /^Ya tienes otra reserva a esa hora/],
    ['ha cambiado a la vez', conflicto('Otra petición ha cambiado el recurso'), {}, /Vuelve a intentarlo/],
    ['ha empezado o se ha cancelado', error(409, 'INVALID_STATE'), { estado: 'cancelado' }, /ha empezado o se ha cancelado/],
    ['Reservas caído', caido('reservas'), {}, /reservas no están disponibles/],
  ])('%s', (_caso, err, cambios, mensaje) => {
    expect(alUnirse(err, cambios).message).toMatch(mensaje);
  });

  it('nivel fuera de rango: dice el suyo, el del partido y a cuáles puede unirse', () => {
    const err = alUnirse(error(403, 'FORBIDDEN'), { nivelObjetivo: 5 });

    expect(err.message).toBe('Tu nivel es 3,5 y este partido pide 5. Puedes unirte a partidos de nivel 3 a 4.');
  });

  it('otro 403 se queda con el mensaje del servidor', () => {
    expect(alUnirse(error(403, 'FORBIDDEN', 'A los jugadores los pone el club'), { nivelObjetivo: 3.5 }).message).toBe('A los jugadores los pone el club');
  });
});

describe('partidos · errores al abrir, dejarlo y registrar', () => {
  it('club sin matchmaking: sigue siendo un error de plan y dice qué hacer', () => {
    const err = errorAlAbrir(error(403, 'FEATURE_NOT_IN_PLAN'));

    expect(err.isPlanError).toBe(true);
    expect(err.message).toBe('Este club no empareja por nivel');
    expect(err.details[0].message).toMatch(/Cualquiera/);
  });

  it('409 al abrir: reserva que ya no vale o que ya tiene partido', () => {
    expect(errorAlAbrir(error(409, 'INVALID_STATE')).message).toMatch(/Elige otra/);
    expect(errorAlAbrir(error(409, 'CONFLICT', 'Esta reserva ya tiene un partido')).message).toBe('Esta reserva ya tiene un partido');
  });

  it('409 al salir, cancelar o registrar', () => {
    expect(errorAlDejarlo(error(409, 'INVALID_STATE')).message).toMatch(/ya no se puede cambiar/);
    expect(errorAlRegistrar(error(409, 'INVALID_STATE')).message).toMatch(/No se puede guardar el resultado/);
    expect(errorAlRegistrar(error(409, 'CONFLICT')).message).toMatch(/Vuelve a abrirlo/);
  });
});
