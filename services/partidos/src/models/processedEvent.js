const { Schema, model } = require('mongoose');

const SIETE_DIAS = 7 * 24 * 3600;

/**
 * Ids de los eventos ya procesados (comunicacion.md §8, idempotencia). Un evento repetido hace ack sin procesarse.
 * Caducan a los 7 días: RabbitMQ no reentrega un mensaje tan viejo.
 */
const processedEventSchema = new Schema(
  {
    _id: { type: String, required: true },
    type: { type: String, required: true },
    procesadoEn: { type: Date, default: Date.now, expires: SIETE_DIAS },
  },
  { collection: 'processed_events', versionKey: false },
);

module.exports = model('ProcessedEvent', processedEventSchema);
