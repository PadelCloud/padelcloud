const { validationError } = require('../errors/common');
const catalog = require('../pricing/catalog');
const suscripcionService = require('../services/suscripcion');

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function planProblems(plan) {
  const plans = catalog.planNames();
  return plans.includes(plan) ? [] : [{ field: 'plan', message: `Debe ser uno de: ${plans.join(', ')}` }];
}

// 0 es no tenerlo; si se tiene, entre el mínimo y el máximo del pricing, y solo en los planes que lo admiten.
function addOnProblem(plan, name, quantity) {
  const addOn = catalog.addOn(name);
  if (!addOn) return 'No existe ese add-on';
  if (!Number.isInteger(quantity) || (quantity !== 0 && (quantity < addOn.min || quantity > addOn.max))) {
    return `Debe ser un número entero: 0 para no tenerlo, o de ${addOn.min} a ${addOn.max}`;
  }
  if (quantity > 0 && catalog.planNames().includes(plan) && !addOn.availableFor.includes(plan)) {
    return `No se puede contratar con el plan ${plan}: solo con ${addOn.availableFor.join(', ')}`;
  }
  return null;
}

function addOnsProblems(plan, addOns) {
  if (addOns == null) return [];
  if (!isObject(addOns)) return [{ field: 'addOns', message: 'Debe ser un objeto con la cantidad de cada pack' }];
  return Object.entries(addOns)
    .map(([name, quantity]) => ({ field: `addOns.${name}`, message: addOnProblem(plan, name, quantity) }))
    .filter(({ message }) => message);
}

// PUT reemplaza: los add-ons que no llegan se quedan a 0. Premium no admite packs, así que al subir
// a Premium se mandan a 0 o sin addOns.
function subscriptionBody(req) {
  const body = req.body;
  if (!isObject(body)) throw validationError([{ field: 'body', message: 'Debe ser un objeto JSON con plan y addOns' }]);
  const details = [...planProblems(body.plan), ...addOnsProblems(body.plan, body.addOns)];
  if (details.length) throw validationError(details);
  const addOns = Object.fromEntries(catalog.addOnNames().map((name) => [name, body.addOns?.[name] ?? 0]));
  return { plan: body.plan, addOns };
}

// requireClubOwner ya ha cargado el club y comprobado que es del admin.
async function get(req, res) {
  res.json(await suscripcionService.get(req.club, { requestId: req.id }));
}

async function replace(req, res) {
  res.json(await suscripcionService.change(req.club, subscriptionBody(req), { requestId: req.id }));
}

module.exports = { get, replace };
