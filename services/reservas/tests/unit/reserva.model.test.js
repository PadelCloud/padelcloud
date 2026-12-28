const { Types } = require('mongoose');
const { Reserva, ESTADOS } = require('../../src/models/Reserva');

const id = () => new Types.ObjectId();
const jugadorId = id();

const valida = (cambios = {}) =>
  new Reserva({
    clubId: id(),
    pistaId: id(),
    jugadorId,
    jugadores: [jugadorId, id()],
    inicio: new Date('2026-12-20T18:00:00Z'),
    fin: new Date('2026-12-20T19:30:00Z'),
    ...cambios,
  });

// Devuelve los campos con error ({ campo: mensaje }) o {} si es válida.
const errores = (reserva) => {
  const err = reserva.validateSync();
  return err ? Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v.message])) : {};
};

describe('Modelo Reserva', () => {
  it('acepta una reserva correcta y la crea confirmada', () => {
    const reserva = valida();

    expect(errores(reserva)).toEqual({});
    expect(reserva.estado).toBe(ESTADOS.CONFIRMADA);
  });

  it('exige clubId, pistaId, jugadorId, inicio y fin', () => {
    const reserva = new Reserva({ jugadores: [id()] });

    expect(Object.keys(errores(reserva)).sort()).toEqual(['clubId', 'fin', 'inicio', 'jugadorId', 'pistaId']);
  });

  it('rechaza que fin no sea posterior a inicio', () => {
    const reserva = valida({ fin: new Date('2026-12-20T18:00:00Z') });

    expect(errores(reserva)).toEqual({ fin: 'Debe ser posterior a inicio' });
  });

  it('rechaza reservas de más de 3 horas', () => {
    const reserva = valida({ fin: new Date('2026-12-20T21:01:00Z') });

    expect(errores(reserva).fin).toMatch(/180 minutos/);
  });

  it('acepta una reserva sin jugadores (la crea un admin_club y los añade después)', () => {
    expect(errores(valida({ jugadores: [] })).jugadores).toBeUndefined();
  });

  it('rechaza una reserva de más de 4 jugadores', () => {
    expect(errores(valida({ jugadores: [id(), id(), id(), id(), id()] })).jugadores).toBe('Como mucho 4 jugadores');
  });

  it('rechaza jugadores repetidos', () => {
    const reserva = valida({ jugadores: [jugadorId, jugadorId] });

    expect(errores(reserva).jugadores).toBe('Hay jugadores repetidos');
  });

  it('rechaza un estado que no existe', () => {
    expect(errores(valida({ estado: 'pendiente' }))).toHaveProperty('estado');
  });

  it('rechaza un precio negativo', () => {
    expect(errores(valida({ precio: -1 }))).toHaveProperty('precio');
  });

  it('se serializa con "id" y sin "_id" ni "__v"', () => {
    const json = valida().toJSON();

    expect(json.id).toMatch(/^[0-9a-f]{24}$/);
    expect(json).not.toHaveProperty('_id');
    expect(json).not.toHaveProperty('__v');
  });
});
