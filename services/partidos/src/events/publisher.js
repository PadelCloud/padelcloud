/**
 * Publicador de eventos de Partidos. STUB hasta T40 (#49): solo registra el evento, no lo manda a RabbitMQ.
 *
 * Contrato acordado (PLAN.md, T40), que T40 tiene que respetar:
 * - `occurredAt`: cuándo ocurrió; si no se indica, ahora. En `elo.actualizado` es el `calculadoEn` de la Lambda.
 * - No lanza: la operación del usuario ya está guardada y no se deshace (comunicacion.md §8).
 */
async function publicar(type, _data, { occurredAt = new Date().toISOString() } = {}) {
  console.log(`[eventos] ${type} (${occurredAt}) sin publicar: falta el publicador de RabbitMQ (T40)`);
}

module.exports = { publicar };
