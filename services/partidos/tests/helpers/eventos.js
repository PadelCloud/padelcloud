const { randomUUID } = require('node:crypto');

/** Evento con el sobre común (comunicacion.md §8), como lo publican los otros servicios. */
const evento = (type, data, cambios = {}) => ({
  id: randomUUID(),
  type,
  version: 1,
  occurredAt: '2026-12-20T10:00:00.000Z',
  source: type.split('.')[0] === 'reserva' ? 'reservas' : 'jugadores',
  data,
  ...cambios,
});

/** Mensaje de amqplib con el evento (o el texto tal cual) y la cabecera `x-retries` si se indica. */
function mensaje(contenido, { retries } = {}) {
  const texto = typeof contenido === 'string' ? contenido : JSON.stringify(contenido);
  return {
    content: Buffer.from(texto),
    properties: {
      contentType: 'application/json',
      messageId: contenido.id,
      headers: retries === undefined ? {} : { 'x-retries': retries },
    },
  };
}

/** Canal de consumo falso: guarda los ack, nack y reenvíos. */
const canalFalso = () => ({ ack: jest.fn(), nack: jest.fn(), sendToQueue: jest.fn(() => true) });

module.exports = { evento, mensaje, canalFalso };
