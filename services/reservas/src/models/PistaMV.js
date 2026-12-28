// Vista materializada de las pistas de Clubes, alimentada por los eventos pista.*. Solo se
// escribe desde services/pistasMV.js. Una pista eliminada se marca en vez de borrarse: así un
// evento anterior que llegue tarde no la recupera.
const { Schema, model } = require('mongoose');

const pistaMVSchema = new Schema(
  {
    pistaId: { type: Schema.Types.ObjectId, required: true, unique: true },
    clubId: { type: Schema.Types.ObjectId, required: true },
    nombre: String,
    exterior: { type: Boolean, required: true },
    precioHora: { type: Number, min: 0 },
    geo: { lat: Number, lng: Number },
    horario: Schema.Types.Mixed, // el del club, tal como lo manda Clubes
    eliminada: { type: Boolean, default: false },
    actualizadoEn: { type: Date, required: true }, // occurredAt del último evento aplicado
  },
  { collection: 'pistas_mv', versionKey: false },
);

module.exports = { PistaMV: model('PistaMV', pistaMVSchema) };
