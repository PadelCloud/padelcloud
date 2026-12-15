// Exchange de los eventos de dominio (comunicacion.md §8). Lo define P3 en infra/rabbitmq y aquí
// se declara con los mismos argumentos: si no coincidieran, RabbitMQ rechazaría la declaración.
module.exports = {
  EXCHANGE: 'padelcloud.events',
  EXCHANGE_TYPE: 'topic',
};
