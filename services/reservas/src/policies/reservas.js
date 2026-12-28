// Quién puede hacer qué con una reserva. Funciones puras (sin Express ni BD): las aplica
// el middleware autorizar() en las rutas, y se prueban con tests unitarios.
// `user` es req.user; `ctx` = { reserva, datos, claveInterna } (la reserva cargada, la
// entrada validada y si ha llegado la x-internal-key correcta).
const ROL_ADMIN = 'admin_club';

const esAdminDelClub = (user, clubId) => user.rol === ROL_ADMIN && user.clubId === String(clubId);
const esCreador = (user, reserva) => String(reserva.jugadorId) === user.id;
const juegaEn = (user, reserva) => reserva.jugadores.some((id) => String(id) === user.id);

const regla = (mensaje, permite) => Object.freeze({ mensaje, permite });

const puede = Object.freeze({
  // Un jugador reserva en cualquier club; un admin, solo en el suyo.
  crear: regla('Solo puedes crear reservas en tu club', (user, { datos }) =>
    user.rol !== ROL_ADMIN || esAdminDelClub(user, datos.clubId)),

  ver: regla('No puedes ver esta reserva', (user, { reserva }) =>
    esCreador(user, reserva) || juegaEn(user, reserva) || esAdminDelClub(user, reserva.clubId)),

  // Los jugadores añadidos no la modifican: si no pueden ir, se salen.
  modificar: regla('No puedes modificar esta reserva', (user, { reserva }) =>
    esCreador(user, reserva) || esAdminDelClub(user, reserva.clubId)),

  eliminar: regla('No puedes eliminar esta reserva', (user, { reserva }) =>
    esCreador(user, reserva) || esAdminDelClub(user, reserva.clubId)),

  // El creador añade a quien quiera, esté abierta o no. Un jugador se añade a sí mismo solo
  // si está abierta y la petición llega desde Partidos (clave interna), que mira el nivel.
  anadirJugador: regla('No puedes añadir jugadores a esta reserva', (user, { reserva, datos, claveInterna }) =>
    esCreador(user, reserva) || (datos.jugadorId === user.id && reserva.abierta === true && claveInterna === true)),

  // Cada uno se quita a sí mismo (si no puede ir, se sale); el creador y el admin del club
  // quitan a otros. Que el creador no pueda salirse lo comprueba el servicio (409).
  quitarJugador: regla('No puedes quitar a este jugador de la reserva', (user, { reserva, datos }) =>
    datos.jugadorId === user.id || esCreador(user, reserva) || esAdminDelClub(user, reserva.clubId)),
});

module.exports = { puede, juegaEn, ROL_ADMIN };
