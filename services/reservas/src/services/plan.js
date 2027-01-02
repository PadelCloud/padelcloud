// Límites del plan que se consumen (reservasMes). Va al final, justo antes de guardar: así no
// se gasta cupo en peticiones que acaban en 400 o 409. Si la operación falla después, el
// consumo se revierte (infra/pricing/README.md §3.3).
const client = require('prom-client');
const space = require('../clients/space');
const { RespuestaError } = require('../clients/http');
const { AppError } = require('../errors/AppError');
const { llamarA, noDisponible } = require('../errors/dependencias');
const { register } = require('../middlewares/metrics');

const revertidos = new client.Counter({
  name: 'space_consumos_revertidos_total',
  help: 'Consumos de SPACE deshechos porque la operación falló después',
  labelNames: ['resultado'],
  registers: [register],
});

async function revertir(clubId, funcionalidad, consumptionId) {
  try {
    await space.revertir(clubId, funcionalidad, consumptionId);
    revertidos.inc({ resultado: 'ok' });
  } catch (err) {
    // SPACE permite revertir durante 24 h; queda en el log para hacerlo a mano.
    console.error(`[space] no se pudo revertir el consumo ${consumptionId} del club ${clubId}:`, err.message);
    revertidos.inc({ resultado: 'error' });
  }
}

// Consume 1 del límite de `regla` y ejecuta `operacion`; si falla, revierte y relanza.
async function conConsumo(clubId, regla, operacion) {
  const consumo = await llamarA('space', () => space.consumir(clubId, regla.funcionalidad, regla.limite));
  if (!consumo.cabe) {
    throw new AppError(403, 'PLAN_LIMIT_EXCEEDED', regla.mensaje(consumo.limite), [
      { field: regla.limite, message: `${consumo.limite}/${consumo.limite}` },
    ]);
  }
  try {
    return await operacion();
  } catch (err) {
    await revertir(clubId, regla.funcionalidad, consumo.consumptionId);
    throw err;
  }
}

// SPACE responde 404 si el club no tiene contrato: para quien pregunta, el club no existe.
async function consultarPlan(clubId) {
  try {
    return await Promise.all([space.limite(clubId, 'antelacionDias'), space.tieneCancelacionLluvia(clubId)]);
  } catch (err) {
    if (err instanceof RespuestaError && err.status === 404) throw new AppError(404, 'NOT_FOUND', 'El club no existe');
    throw err;
  }
}

// GET /reservas/condiciones: lo que el plan del club permite al reservar, para la pantalla.
async function condiciones(clubId) {
  const [antelacionDias, cancelacionLluvia] = await llamarA('space', () => consultarPlan(clubId));
  if (typeof antelacionDias !== 'number') throw noDisponible('space');
  return { clubId, antelacionDias, cancelacionLluvia };
}

module.exports = { conConsumo, condiciones };
