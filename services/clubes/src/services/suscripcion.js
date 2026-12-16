// Suscripción del club a un plan (B7): GET/PUT /clubes/{id}/suscripcion y el job que aplica los cambios
// pendientes. Reglas de pricing.md §5 con la fecha de la fila del 2026-12-14 de docs/clubes/README.md:
// subir o añadir packs se aplica ya en SPACE; bajar o quitar espera a la renovación del contrato.
const Club = require('../models/Club');
const AppError = require('../errors/AppError');
const space = require('../clients/space');
const catalog = require('../pricing/catalog');
const { nextRenewal } = require('../pricing/renewal');
const pistasService = require('./pistas');

// Lo que el club tiene y SPACE no cuenta, con el límite del plan que lo acota.
const USAGE = {
  maxPistas: { count: (club) => pistasService.countByClub(club._id), nombre: 'pistas' },
  maxFotos: { count: async (club) => club.fotos.length, nombre: 'fotos' },
};

// Todos los add-ons con su cantidad, 0 si no se tiene: la forma que da y recibe la API.
const withAllAddOns = (addOns = {}) => Object.fromEntries(catalog.addOnNames().map((name) => [name, addOns[name] ?? 0]));

const sameSubscription = (a, b) => a.plan === b.plan && catalog.addOnNames().every((name) => a.addOns[name] === b.addOns[name]);

// Un cambio que cuesta menos al mes es una bajada, aunque cambie a la vez el plan y los packs
// (Pro → Básico con 3 packs de reservas cuesta más: es una subida). Lo mismo que el mock del frontend.
const isDowngrade = (current, desired) => catalog.monthlyPrice(desired) < catalog.monthlyPrice(current);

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

const savePending = (club, pendiente) => Club.updateOne({ _id: club._id }, { $set: { cambioPendiente: pendiente } });

async function get(club, options = {}) {
  return toView(club, await space.getContract(club.id, options), pendingOf(club));
}

// La bajada se guarda y no se manda a SPACE: un PUT nuevo la sustituye.
async function schedule(club, current, desired) {
  const pendiente = { ...desired, efectivoEn: nextRenewal(current.renovacion) };
  await savePending(club, pendiente);
  return toView(club, current, pendiente);
}

// Una subida, o volver al plan actual, anula la bajada pendiente. Se anula antes de llamar a SPACE:
// si falla lo segundo, el club se queda como estaba y sin bajada, en lugar de subir y que el job
// le aplique después una bajada que ya no quería.
async function apply(club, current, desired, options) {
  if (club.cambioPendiente) await savePending(club, null);
  const applied = sameSubscription(current, desired) ? current : await space.updateContract(club.id, desired, options);
  return toView(club, applied, null);
}

// desired: { plan, addOns } ya validado (controllers/suscripcion.js).
async function change(club, desired, options = {}) {
  const current = await space.getContract(club.id, options);
  if (!sameSubscription(current, desired)) {
    const details = await conflictsWith(club, desired);
    if (details.length) throw downgradeConflict(details);
  }
  return isDowngrade(current, desired) ? schedule(club, current, desired) : apply(club, current, desired, options);
}

// ---------------------------------------------------------------- job

// Solo se borra el cambio que se ha aplicado: si un PUT lo ha sustituido entre medias, se queda el nuevo.
function clearIfUnchanged(club, pendiente) {
  const filter = { _id: club._id, 'cambioPendiente.plan': pendiente.plan, 'cambioPendiente.efectivoEn': pendiente.efectivoEn };
  catalog.addOnNames().forEach((name) => {
    filter[`cambioPendiente.addOns.${name}`] = pendiente.addOns[name];
  });
  return Club.updateOne(filter, { $set: { cambioPendiente: null } });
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
  await space.updateContract(club.id, { plan: pendiente.plan, addOns: pendiente.addOns });
  await clearIfUnchanged(club, pendiente);
  console.info(`[suscripcion] Aplicado el cambio del club ${club.id} a ${pendiente.plan}`);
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
