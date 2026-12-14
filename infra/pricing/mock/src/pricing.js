const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const DEFAULT_FILE = path.join(__dirname, '..', '..', 'PadelCloud.yml');

function loadPricing(file = process.env.PRICING_FILE || DEFAULT_FILE) {
  const raw = YAML.parse(fs.readFileSync(file, 'utf8'));
  return {
    service: raw.saasName.toLowerCase(),
    version: String(raw.version),
    features: raw.features ?? {},
    usageLimits: raw.usageLimits ?? {},
    plans: raw.plans ?? {},
    addOns: raw.addOns ?? {},
  };
}

function defaults(items) {
  return Object.fromEntries(Object.entries(items).map(([name, item]) => [name, item.defaultValue]));
}

function overrides(items) {
  return Object.fromEntries(Object.entries(items ?? {}).map(([name, item]) => [name, item.value]));
}

/** Features and usage limits of a plan plus its add-ons, by short name (SPACE's pricingContext). */
function contextFor(pricing, plan, addOns = {}) {
  const features = { ...defaults(pricing.features), ...overrides(pricing.plans[plan]?.features) };
  const usageLimits = { ...defaults(pricing.usageLimits), ...overrides(pricing.plans[plan]?.usageLimits) };
  for (const [name, quantity] of Object.entries(addOns)) {
    const addOn = pricing.addOns[name];
    Object.assign(features, overrides(addOn.features));
    for (const [limit, extension] of Object.entries(overrides(addOn.usageLimitsExtensions))) {
      usageLimits[limit] += extension * quantity;
    }
  }
  return { features, usageLimits };
}

/** Limits a feature's expression reads from subscriptionContext: the ones SPACE reports and consumes. */
function trackedLimits(feature) {
  return [...(feature.expression ?? '').matchAll(/subscriptionContext\['(\w+)'\]/g)].map((match) => match[1]);
}

/** Runs the feature's expression from our own PadelCloud.yml (trusted input), as SPACE does. */
function evaluateExpression(feature, pricingContext, subscriptionContext) {
  if (!feature.expression) return Boolean(pricingContext.features[feature.name]);
  return Boolean(new Function('pricingContext', 'subscriptionContext', `return (${feature.expression});`)(
    pricingContext,
    subscriptionContext,
  ));
}

function isRenewable(pricing, limit) {
  return pricing.usageLimits[limit]?.type === 'RENEWABLE';
}

module.exports = { loadPricing, contextFor, trackedLimits, evaluateExpression, isRenewable };
