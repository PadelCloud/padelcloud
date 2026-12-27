// Planes, precios, límites y add-ons tal como están en PadelCloud.yml (Pricing2Yaml), el mismo fichero
// que tiene cargado SPACE. La suscripción (B7) los necesita para lo que SPACE no hace: separar lo que
// sube de lo que baja en un cambio y comprobar los límites de un plan que el club aún no tiene.
// Cambiar el pricing no exige tocar este código (infra/pricing/README.md §9).
const { readFileSync } = require('node:fs');
const YAML = require('yaml');
const { getConfig } = require('../config');

// SPACE representa «ilimitado» con 1.000.000 (infra/pricing/README.md §2).
const UNLIMITED = 1_000_000;

const toLimit = (value) => (value >= UNLIMITED ? Infinity : value);

// Un plan sin el límite (Básico tiene usageLimits: null) se queda con el defaultValue.
function planLimits(pricing, plan) {
  return Object.fromEntries(
    Object.entries(pricing.usageLimits).map(([name, limit]) => [name, plan.usageLimits?.[name]?.value ?? limit.defaultValue]),
  );
}

function parse(pricing) {
  const plans = Object.fromEntries(
    Object.entries(pricing.plans).map(([name, plan]) => [name, { price: plan.price, limits: planLimits(pricing, plan) }]),
  );
  const addOns = Object.fromEntries(
    Object.entries(pricing.addOns ?? {}).map(([name, addOn]) => [
      name,
      {
        price: addOn.price,
        availableFor: addOn.availableFor ?? Object.keys(plans),
        extensions: Object.fromEntries(Object.entries(addOn.usageLimitsExtensions ?? {}).map(([limit, { value }]) => [limit, value])),
        min: addOn.subscriptionConstraints?.minQuantity ?? 1,
        max: addOn.subscriptionConstraints?.maxQuantity ?? 1,
      },
    ]),
  );
  return { plans, addOns };
}

function load(file) {
  try {
    return parse(YAML.parse(readFileSync(file, 'utf8')));
  } catch (err) {
    throw new Error(`No se pudo leer el pricing de ${file}: ${err.message}`, { cause: err });
  }
}

let cached;

// Se lee una vez. server.js lo pide al arrancar para que un fichero que falta o no se entiende
// se vea en el arranque y no en el primer cambio de plan.
function getCatalog() {
  cached ??= load(getConfig().pricing.file);
  return cached;
}

const planNames = () => Object.keys(getCatalog().plans);
const addOnNames = () => Object.keys(getCatalog().addOns);
const addOn = (name) => getCatalog().addOns[name];

const contracted = (addOns) => Object.entries(addOns).filter(([, quantity]) => quantity > 0);

// Los planes se ordenan por precio: Básico < Pro < Premium.
const higherPlan = (a, b) => (getCatalog().plans[b].price > getCatalog().plans[a].price ? b : a);

// Lo más alto de dos suscripciones { plan, addOns: { packPistas: 1, … } }, parte a parte: el plan más
// alto y, de cada pack, la cantidad mayor, salvo los que ese plan no admite (Premium no tiene packs).
function higherOf(a, b) {
  const plan = higherPlan(a.plan, b.plan);
  const quantity = (name) => (addOn(name).availableFor.includes(plan) ? Math.max(a.addOns[name] ?? 0, b.addOns[name] ?? 0) : 0);
  return { plan, addOns: Object.fromEntries(addOnNames().map((name) => [name, quantity(name)])) };
}

// Valor de un límite con los add-ons sumados; Infinity si es ilimitado.
function limitOf({ plan, addOns }, limit) {
  const base = getCatalog().plans[plan].limits[limit];
  const extra = contracted(addOns).reduce((total, [name, quantity]) => total + (addOn(name).extensions[limit] ?? 0) * quantity, 0);
  return toLimit(base) === Infinity ? Infinity : toLimit(base + extra);
}

module.exports = { getCatalog, planNames, addOnNames, addOn, higherOf, limitOf };
