const { Schema, model } = require('mongoose');

/** Partidos y victorias de un jugador en un club, para el ranking del club (comunicacion.md §7.5). */
const participacionSchema = new Schema(
  {
    clubId: { type: Schema.Types.ObjectId, required: true },
    jugadorId: { type: Schema.Types.ObjectId, required: true },
    partidosJugados: { type: Number, min: 0 },
    victorias: { type: Number, min: 0 },
  },
  { collection: 'participaciones', versionKey: false },
);
participacionSchema.index({ clubId: 1, jugadorId: 1 }, { unique: true });

module.exports = model('Participacion', participacionSchema);
