const { Schema, model } = require('mongoose');

/**
 * Vista materializada de los jugadores (CLAUDE.md §4 y §5): los datos que pide `POST /elo` sin llamar a Jugadores.
 * La rellenan los eventos `jugador.*` y `elo.actualizado` (T41); aquí solo se lee.
 */
const jugadorMVSchema = new Schema(
  {
    jugadorId: { type: Schema.Types.ObjectId, required: true, unique: true },
    nombre: { type: String, required: true },
    nivel: { type: Number, required: true },
    elo: { type: Number },
    ciudad: { type: String, required: true },
  },
  { collection: 'jugadores_mv' },
);

module.exports = model('JugadorMV', jugadorMVSchema);
