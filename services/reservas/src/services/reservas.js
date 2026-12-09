// Lógica de negocio de reservas, sin Express (no recibe req ni res) y SIN permisos: quién
// puede hacer cada cosa lo comprueban los middlewares de las rutas (src/policies). Así la
// usan igual los controladores, el job de lluvia y los consumidores de eventos.
// Los errores esperados se lanzan como AppError (src/errors/AppError.js).
const { Reserva, ESTADOS } = require('../models/Reserva');
const { AppError } = require('../errors/AppError');
const { ROL_ADMIN } = require('../policies/reservas');

// ---------- Reglas ----------
// El creador juega la reserva: si es un jugador y no se ha incluido, se añade.
// Un admin_club reserva para otros (p. ej. partidos de un torneo) y no se añade.
function jugadoresDe(user, jugadores) {
  if (user.rol === ROL_ADMIN || jugadores.includes(user.id)) return jugadores;
  return [user.id, ...jugadores];
}

function comprobarInicioFuturo(inicio) {
  if (inicio <= new Date()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'La reserva no es válida', [
      { field: 'inicio', message: 'Debe ser una fecha futura' },
    ]);
  }
}

// Reservas confirmadas que se solapan con [inicio, fin): empiezan antes de que acabe
// esta y acaban después de que empiece. Las canceladas no ocupan la pista.
const solapadas = (inicio, fin) => ({ estado: ESTADOS.CONFIRMADA, inicio: { $lt: fin }, fin: { $gt: inicio } });

async function comprobarPistaLibre({ pistaId, inicio, fin }) {
  const ocupada = await Reserva.exists({ pistaId, ...solapadas(inicio, fin) });
  if (ocupada) throw new AppError(409, 'PISTA_OCUPADA', 'La pista ya está reservada en ese horario');
}

// ---------- Casos de uso ----------
async function crear(datos, user) {
  comprobarInicioFuturo(datos.inicio);
  // TODO: datos de la pista (PistaMV / Clubes) para validar clubId y calcular el precio.
  // TODO: límites del plan del club en SPACE (reservas al mes y antelación).
  await comprobarPistaLibre(datos);

  const reserva = await Reserva.create({
    ...datos,
    jugadorId: user.id,
    jugadores: jugadoresDe(user, datos.jugadores),
  });
  // TODO: publicar reserva.creada.
  return reserva;
}

// Borra de verdad (un GET posterior da 404). Lo usa, p. ej., la saga de torneos de P4.
async function eliminar(reserva) {
  await reserva.deleteOne();
  // TODO: publicar reserva.cancelada con motivo "eliminada".
}

module.exports = { crear, eliminar };
