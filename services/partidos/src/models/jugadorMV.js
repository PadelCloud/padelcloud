const { Schema, model } = require('mongoose');

/**
 * Vista materializada de los jugadores (CLAUDE.md §4 y §5): los datos que pide `POST /elo` sin llamar a Jugadores.
 * La rellena el consumidor de eventos (T41, src/services/jugadoresMV.js). Como el orden de los eventos no está
 * garantizado, guarda el `occurredAt` del último aplicado (comunicacion.md §8): uno para los datos (`jugador.*`) y
 * otro para el ELO, que solo cambia con `elo.actualizado` (docs/ranking/README.md §4).
 *
 * `jugador.eliminado` no borra la ficha: la deja `eliminado`, sin datos y con su fecha, para que un `jugador.*`
 * atrasado no la recupere. Para `POST /elo`, un jugador eliminado cuenta como que no está.
 */
function conDatos() {
  return !this.eliminado;
}

const jugadorMVSchema = new Schema(
  {
    jugadorId: { type: Schema.Types.ObjectId, required: true, unique: true },
    nombre: { type: String, required: conDatos },
    nivel: { type: Number, required: conDatos, min: 1, max: 7 },
    elo: { type: Number, min: 0 },
    ciudad: { type: String, required: conDatos },
    eliminado: { type: Boolean, default: false },
    datosActualizadosEn: { type: Date, default: null },
    eloActualizadoEn: { type: Date, default: null },
  },
  { collection: 'jugadores_mv' },
);

module.exports = model('JugadorMV', jugadorMVSchema);
