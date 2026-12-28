// Ids de los eventos ya procesados: un evento repetido no se aplica dos veces
// (comunicacion.md §8). Se borran solos a los 7 días.
const { Schema, model } = require('mongoose');

const SIETE_DIAS_S = 7 * 24 * 60 * 60;

const processedEventSchema = new Schema(
  {
    _id: { type: String, required: true },
    type: { type: String, required: true },
    procesadoEn: { type: Date, default: Date.now, expires: SIETE_DIAS_S },
  },
  { collection: 'processed_events', versionKey: false },
);

module.exports = { ProcessedEvent: model('ProcessedEvent', processedEventSchema) };
