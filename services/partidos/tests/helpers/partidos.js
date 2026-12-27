const Partido = require('../../src/models/partido');
const AppError = require('../../src/errors/AppError');
const { newId } = require('./tokens');

const EN_DOS_DIAS = new Date(Date.now() + 2 * 24 * 3600 * 1000);

const reservasCaido = () => new AppError(503, 'SERVICE_UNAVAILABLE', 'El servicio de reservas no está disponible');

/** Reserva como la devuelve Reservas: del organizador, confirmada y sin empezar. */
function reservaDe(organizadorId, cambios = {}) {
  return {
    id: newId(),
    clubId: newId(),
    pistaId: newId(),
    jugadorId: organizadorId,
    jugadores: [organizadorId],
    inicio: EN_DOS_DIAS.toISOString(),
    fin: new Date(EN_DOS_DIAS.getTime() + 3600 * 1000).toISOString(),
    estado: 'confirmada',
    abierta: false,
    precio: 24,
    ...cambios,
  };
}

/** Partido ya guardado, sin pasar por Reservas. */
function guardarPartido(cambios = {}) {
  const organizadorId = cambios.organizadorId ?? newId();
  return Partido.create({
    reservaId: newId(),
    clubId: newId(),
    organizadorId,
    jugadores: [organizadorId],
    jugadoresReserva: [organizadorId],
    ...cambios,
  });
}

module.exports = { reservaDe, guardarPartido, reservasCaido };
