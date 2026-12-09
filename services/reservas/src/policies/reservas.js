// Quién puede hacer qué con una reserva. Funciones puras (sin Express ni BD): las aplica
// el middleware autorizar() en las rutas, y se prueban con tests unitarios.
// `user` es req.user; `ctx` = { reserva, datos } (la reserva cargada y la entrada validada).
const ROL_ADMIN = 'admin_club';

const esAdminDelClub = (user, clubId) => user.rol === ROL_ADMIN && user.clubId === String(clubId);
const esCreador = (user, reserva) => String(reserva.jugadorId) === user.id;

const regla = (mensaje, permite) => Object.freeze({ mensaje, permite });

const puede = Object.freeze({
  // Un jugador reserva en cualquier club; un admin, solo en el suyo.
  crear: regla('Solo puedes crear reservas en tu club', (user, { datos }) =>
    user.rol !== ROL_ADMIN || esAdminDelClub(user, datos.clubId)),

  eliminar: regla('No puedes eliminar esta reserva', (user, { reserva }) =>
    esCreador(user, reserva) || esAdminDelClub(user, reserva.clubId)),
});

module.exports = { puede, ROL_ADMIN };
