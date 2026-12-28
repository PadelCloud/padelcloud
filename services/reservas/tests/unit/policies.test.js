const { puede } = require('../../src/policies/reservas');

const CLUB = '6751a0c2e4b0a1b2c3d4e5f6';
const CREADOR = { id: 'creador', rol: 'jugador' };
const AÑADIDO = { id: 'añadido', rol: 'jugador' };
const OTRO = { id: 'otro', rol: 'jugador' };
const ADMIN = { id: 'admin', rol: 'admin_club', clubId: CLUB };
const ADMIN_OTRO_CLUB = { id: 'admin2', rol: 'admin_club', clubId: 'otro-club' };

const reserva = { jugadorId: 'creador', jugadores: ['creador', 'añadido'], clubId: CLUB };
const permite = (regla, user, ctx = { reserva }) => regla.permite(user, ctx);

describe('Políticas de reservas', () => {
  it.each([
    ['ver', [CREADOR, AÑADIDO, ADMIN], [OTRO, ADMIN_OTRO_CLUB]],
    ['modificar', [CREADOR, ADMIN], [AÑADIDO, OTRO, ADMIN_OTRO_CLUB]],
    ['eliminar', [CREADOR, ADMIN], [AÑADIDO, OTRO, ADMIN_OTRO_CLUB]],
  ])('%s', (accion, si, no) => {
    si.forEach((user) => expect(permite(puede[accion], user)).toBe(true));
    no.forEach((user) => expect(permite(puede[accion], user)).toBe(false));
  });

  describe('anadirJugador', () => {
    const ctx = ({ abierta = false, claveInterna = false, jugadorId = OTRO.id } = {}) => ({
      reserva: { ...reserva, abierta },
      datos: { jugadorId },
      claveInterna,
    });

    it('el creador añade a cualquiera, esté abierta o no', () => {
      expect(permite(puede.anadirJugador, CREADOR, ctx())).toBe(true);
    });

    it('un jugador se añade a sí mismo solo si está abierta y llega la clave interna', () => {
      expect(permite(puede.anadirJugador, OTRO, ctx({ abierta: true, claveInterna: true }))).toBe(true);
      expect(permite(puede.anadirJugador, OTRO, ctx({ abierta: true }))).toBe(false);
      expect(permite(puede.anadirJugador, OTRO, ctx({ claveInterna: true }))).toBe(false);
    });

    it('nadie más que el creador añade a otro, ni el admin del club', () => {
      const aOtro = ctx({ abierta: true, claveInterna: true, jugadorId: 'tercero' });

      [AÑADIDO, OTRO, ADMIN].forEach((user) => expect(permite(puede.anadirJugador, user, aOtro)).toBe(false));
    });
  });

  it('quitarJugador: cada uno a sí mismo; el creador y el admin del club, a otros', () => {
    const a = (jugadorId) => ({ reserva, datos: { jugadorId } });

    [AÑADIDO, CREADOR, ADMIN].forEach((user) => expect(permite(puede.quitarJugador, user, a('añadido'))).toBe(true));
    expect(permite(puede.quitarJugador, OTRO, a('otro'))).toBe(true);
    [OTRO, ADMIN_OTRO_CLUB].forEach((user) => expect(permite(puede.quitarJugador, user, a('añadido'))).toBe(false));
  });

  it('crear: un jugador en cualquier club; un admin solo en el suyo', () => {
    const en = (clubId) => ({ datos: { clubId } });

    expect(permite(puede.crear, OTRO, en('cualquiera'))).toBe(true);
    expect(permite(puede.crear, ADMIN, en(CLUB))).toBe(true);
    expect(permite(puede.crear, ADMIN, en('otro-club'))).toBe(false);
  });

  it('cada regla tiene un mensaje para el 403', () => {
    Object.values(puede).forEach((regla) => expect(regla.mensaje).toEqual(expect.any(String)));
  });
});
