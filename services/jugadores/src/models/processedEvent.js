const mongoose = require('mongoose');

// Idempotencia del consumidor (comunicacion.md §8): ids de eventos ya procesados, con TTL de 7 días.
const processedEventSchema = new mongoose.Schema(
  {
    _id: { type: String },
    type: { type: String, required: true },
    procesadoEn: { type: Date, default: Date.now, expires: '7d' },
  },
  { versionKey: false }
);

module.exports = mongoose.model('ProcessedEvent', processedEventSchema, 'processed_events');
