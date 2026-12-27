// Suscripción del club a un plan (B7): GET/PUT /clubes/{id}/suscripcion y el job que aplica los cambios
// pendientes. Reglas de pricing.md §5 con la fecha de la fila del 2026-12-14 de docs/clubes/README.md,
// parte a parte: subir de plan o añadir un pack se aplica ya en SPACE; bajar de plan o quitar un pack
// espera a la renovación del contrato.
const Club = require('../models/Club');
const AppError = require('../errors/AppError');
const space = require('../clients/space');
const catalog = require('../pricing/catalog');
const { nextRenewal } = require('../pricing/renewal');
const pistasService = require('./pistas');
const { invalidateClubesCache } = require('../cache/clubes');

// Lo que el club tiene y SPACE no cuenta, con el límite del plan que lo acota.
const USAGE = {
  maxPistas: { count: (club) => pistasService.countByClub(club._id), nombre: 'pistas' },
  maxFotos: { count: async (club) => club.fotos.length, nombre: 'fotos' },
};

// Todos los add-ons con su cantidad, 0 si no se tiene: la forma que da y recibe la API.
const withAllAddOns = (addOns = {}) => Object.fromEntries(catalog.addOnNames().map((name) => [name, addOns[name] ?? 0]));

const sameSubscription = (a, b) => a.plan === b.plan && catalog.addOnNames().every((name) => a.addOns[name] === b.addOns[name]);

function pendingOf(club) {
  const cambio = club.cambioPendiente;
  if (!cambio) return null;
  return { plan: cambio.plan, addOns: withAllAddOns(cambio.addOns), efectivoEn: cambio.efectivoEn };
}

function toView(club, { plan, addOns }, pendiente) {
  return {
    clubId: club.id,
    plan,
    addOns: withAllAddOns(addOns),
    cambioPendiente: pendiente && { plan: pendiente.plan, addOns: pendiente.addOns, efectivoEn: pendiente.efectivoEn.toISOString() },
  };
}

const downgradeConflict = (details) =>
  new AppError(409, 'PLAN_DOWNGRADE_CONFLICT', 'El club supera los límites del plan nuevo', details);

// Un detalle por cada límite que el club ya supera con el plan nuevo, diciendo cuánto le sobra.
async function conflictsWith(club, subscription) {
  const checks = await Promise.all(
    Object.entries(USAGE).map(async ([limit, { count, nombre }]) => ({ limit, nombre, used: await count(club), max: catalog.limitOf(subscription, limit) })),
  );
  return checks
    .filter(({ used, max }) => used > max)
    .map(({ limit, nombre, used, max }) => ({
      field: limit,
      message: `Tienes ${used} ${nombre} y el plan nuevo permite ${max}: elimina ${used - max} antes de cambiar`,
    }));
}

// Cambia el contrato en SPACE y vacía la caché del listado (A6), que guarda el plan y el destacado
// de cada club: si no, un club que sube a Premium tardaría hasta 60 s en salir destacado en ?cerca=.
async function updateContract(club, subscription, options = {}) {
  const applied = await space.updateContract(club.id, subscription, options);
  invalidateClubesCache();
  return applied;
}

const savePending = (club, pendiente) => Club.updateOne({ _id: club._id }, { $set: { cambioPendiente: pendiente } });

async function get(club, options = {}) {
  return toView(club, await space.getContract(club.id, options), pendingOf(club));
}

// Sin la fecha de renovación del contrato no se sabe cuándo aplicar lo que baja. Es un fallo de
// integración con SPACE: 500 con el detalle en el log, antes de tocar nada.
function pendingEffectiveDate(current) {
  if (!current.renovacion) throw new Error('El contrato de SPACE no trae resetTimeStamp: no se puede programar el cambio');
  return nextRenewal(current.renovacion);
}

// Un PUT nuevo anula la bajada pendiente antes de llamar a SPACE: si SPACE falla, el club se queda
// como estaba y sin bajada, en lugar de subir y que el job le aplique después una que ya no quería.
async function applyNow(club, current, immediate, options) {
  if (sameSubscription(current, immediate)) return current;
  if (club.cambioPendiente) await savePending(club, null);
  return updateContract(club, immediate, options);
}

// desired: { plan, addOns } ya validado (controllers/suscripcion.js). Lo que sube se aplica ya y, si
// además baja algo, el cambio completo queda pendiente: Básico con 5 packs → Pro sube el plan ahora
// y quita los packs en la renovación. Pedir el plan actual anula la bajada pendiente.
async function change(club, desired, options = {}) {
  const current = await space.getContract(club.id, options);
  if (!sameSubscription(current, desired)) {
    const details = await conflictsWith(club, desired);
    if (details.length) throw downgradeConflict(details);
  }
  const immediate = catalog.higherOf(current, desired);
  const pendiente = sameSubscription(immediate, desired) ? null : { ...desired, efectivoEn: pendingEffectiveDate(current) };
  const applied = await applyNow(club, current, immediate, options);
  if (pendiente || club.cambioPendiente) await savePending(club, pendiente);
  return toView(club, applied, pendiente);
}

// ---------------------------------------------------------------- job

// El club con este cambio pendiente exacto: si un PUT lo ha anulado o sustituido, ya no casa.
function withPending(club, pendiente) {
  const filter = { _id: club._id, 'cambioPendiente.plan': pendiente.plan, 'cambioPendiente.efectivoEn': pendiente.efectivoEn };
  catalog.addOnNames().forEach((name) => {
    filter[`cambioPendiente.addOns.${name}`] = pendiente.addOns[name];
  });
  return filter;
}

const stillPending = (club, pendiente) => Club.exists(withPending(club, pendiente));

// Solo se borra el cambio que se ha aplicado: si un PUT lo ha sustituido entre medias, se queda el nuevo.
const clearIfUnchanged = (club, pendiente) => Club.updateOne(withPending(club, pendiente), { $set: { cambioPendiente: null } });

// Un PUT del admin se ha cruzado con el job mientras SPACE aplicaba la bajada: SPACE tiene la bajada y
// Mongo lo que pidió el admin. No se puede saber cuál quería al final, así que se deja para revisarlo.
function warnCrossed(club, pendiente) {
  console.error(
    `[suscripcion] El club ${club.id} cambió su suscripción mientras se aplicaba la bajada a ${pendiente.plan}: ` +
      'SPACE tiene la bajada; hay que revisar a mano el plan del club',
  );
}

// Si el club ha superado entre medias los límites del plan nuevo, no se aplica y se vuelve a intentar
// en la siguiente pasada: el admin lo ve en GET /suscripcion con efectivoEn ya pasado.
async function applyPending(club) {
  const pendiente = pendingOf(club);
  const details = await conflictsWith(club, pendiente);
  if (details.length) {
    console.warn(`[suscripcion] El cambio del club ${club.id} a ${pendiente.plan} espera: ${details.map((d) => d.message).join('; ')}`);
    return false;
  }
  // El job carga los clubes de una vez y cada llamada a SPACE tarda hasta 3 s: un PUT del admin puede
  // haber anulado o cambiado este cambio entre medias. Se comprueba justo antes de mandarlo a SPACE.
  if (!(await stillPending(club, pendiente))) return false;
  await updateContract(club, { plan: pendiente.plan, addOns: pendiente.addOns });
  const { modifiedCount } = await clearIfUnchanged(club, pendiente);
  if (!modifiedCount) warnCrossed(club, pendiente);
  else console.info(`[suscripcion] Aplicado el cambio del club ${club.id} a ${pendiente.plan}`);
  return true;
}

// Idempotente: aplicar dos veces el mismo plan en SPACE deja el contrato igual. Un club que falla
// (SPACE caído, por ejemplo) no para a los demás y se reintenta en la siguiente pasada.
async function applyDuePending(now = new Date()) {
  const due = await Club.find({ 'cambioPendiente.efectivoEn': { $lte: now } });
  let applied = 0;
  for (const club of due) {
    try {
      if (await applyPending(club)) applied += 1;
    } catch (err) {
      console.error(`[suscripcion] No se pudo aplicar el cambio del club ${club.id}: ${err.message}`);
    }
  }
  return applied;
}

module.exports = { get, change, applyDuePending };
