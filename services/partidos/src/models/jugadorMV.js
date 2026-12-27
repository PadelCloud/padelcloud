const { Schema, model } = require('mongoose');

/**
 * Vista materializada de los jugadores (CLAUDE.md §4 y §5): los datos que pide `POST /elo` sin llamar a Jugadores.
 * La rellena el consumidor de eventos (T41, src/services/jugadoresMV.js). Como el orden de los eventos no está
 * garantizado, guarda el `occurredAt` del último aplicado (comunicacion.md §8): uno para los datos (`jugador.*`) y
 * otro para el ELO, que solo cambia con `elo.actualizado` (docs/ranking/README.md §4).
 */
const jugadorMVSchema = new Schema(
  {
    jugadorId: { type: Schema.Types.ObjectId, required: true, unique: true },
    nombre: { type: String, required: true },
    nivel: { type: Number, required: true, min: 1, max: 7 },
    elo: { type: Number, min: 0 },
    ciudad: { type: String, required: true },
    datosActualizadosEn: { type: Date, default: null },
    eloActualizadoEn: { type: Date, default: null },
  },
  { collection: 'jugadores_mv' },
);

module.exports = model('JugadorMV', jugadorMVSchema);
