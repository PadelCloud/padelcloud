const { Schema, model } = require('mongoose');

/**
 * Partido ya calculado: hace idempotente `POST /elo`. `partidoId` es único y `calculadoEn` es la hora del primer
 * cálculo, la que Partidos usa como `occurredAt` de `elo.actualizado` (docs/ranking §2).
 */
const partidoProcesadoSchema = new Schema(
  {
    partidoId: { type: Schema.Types.ObjectId, required: true, unique: true },
    clubId: { type: Schema.Types.ObjectId, required: true },
    elos: {
      type: [{ _id: false, jugadorId: { type: Schema.Types.ObjectId, required: true }, elo: { type: Number, required: true } }],
      validate: { validator: (elos) => elos.length === 4, message: 'Un partido tiene 4 jugadores' },
    },
    calculadoEn: { type: Date, required: true },
  },
  { collection: 'partidosProcesados', versionKey: false },
);

module.exports = model('PartidoProcesado', partidoProcesadoSchema);
