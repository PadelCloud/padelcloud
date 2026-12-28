// Canal de consumo de mentira y mensajes como los que entrega la cola.
const { randomUUID } = require('node:crypto');

const evento = (type, data, cambios = {}) => ({
  id: randomUUID(), type, version: 1, occurredAt: '2026-12-20T10:00:00.000Z', source: 'clubes', data, ...cambios,
});

const mensaje = (cuerpo, headers = {}) => ({
  content: Buffer.from(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)),
  properties: { messageId: cuerpo.id, contentType: 'application/json', headers },
});

const canalDeConsumo = () => ({ ack: jest.fn(), nack: jest.fn(), sendToQueue: jest.fn() });

module.exports = { evento, mensaje, canalDeConsumo };
