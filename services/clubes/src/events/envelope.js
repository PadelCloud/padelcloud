// Sobre común de los eventos (comunicacion.md §8).
const { randomUUID } = require('node:crypto');

const SOURCE = 'clubes';
const VERSION = 1;

function buildEvent(type, data) {
  return { id: randomUUID(), type, version: VERSION, occurredAt: new Date().toISOString(), source: SOURCE, data };
}

module.exports = { buildEvent };
