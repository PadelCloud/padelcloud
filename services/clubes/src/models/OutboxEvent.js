const mongoose = require('mongoose');

// Outbox: cada evento se guarda aquí y el relay lo envía a RabbitMQ cuando hay broker
// (docs/clubes/README.md, decisión del 2026-12-14). Los enviados se borran solos a los 7 días.
const SENT_TTL_S = 7 * 24 * 60 * 60;

const outboxEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    version: { type: Number, required: true },
    occurredAt: { type: Date, required: true },
    source: { type: String, required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    publishedAt: { type: Date, default: null },
    attempts: { type: Number, default: 0 },
  },
  // minimize: false para que un data vacío ({}) se guarde y el sobre salga completo.
  { collection: 'outbox_events', minimize: false, versionKey: false },
);

outboxEventSchema.index({ publishedAt: 1 }, { expireAfterSeconds: SENT_TTL_S });

outboxEventSchema.statics.fromEvent = function fromEvent({ id, ...rest }) {
  return this.create({ eventId: id, ...rest });
};

outboxEventSchema.methods.toEvent = function toEvent() {
  const { eventId, type, version, occurredAt, source, data } = this;
  return { id: eventId, type, version, occurredAt: occurredAt.toISOString(), source, data };
};

module.exports = mongoose.model('OutboxEvent', outboxEventSchema);
