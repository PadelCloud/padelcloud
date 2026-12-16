/** Validates plans and add-ons the way SPACE does. Returns null or { status, body }. */
function validateSubscription(pricing, { subscriptionPlans, subscriptionAddOns }) {
  const plan = subscriptionPlans?.[pricing.service];
  if (!pricing.plans[plan]) {
    return invalid(404, 'PLAN_NOT_FOUND', 'subscriptionPlans.' + pricing.service, `Plan ${plan} for service ${pricing.service} not found`);
  }
  const addOns = subscriptionAddOns?.[pricing.service] ?? {};
  for (const [name, quantity] of Object.entries(addOns)) {
    const error = validateAddOn(pricing, plan, name, quantity);
    if (error) return error;
  }
  return null;
}

function validateAddOn(pricing, plan, name, quantity) {
  const addOn = pricing.addOns[name];
  const where = `subscriptionAddOns.${pricing.service}.${name}`;
  if (!addOn) return invalid(400, 'ADDON_NOT_FOUND', where, `Add-on ${name} for service ${pricing.service} not found`);
  if (addOn.availableFor && !addOn.availableFor.includes(plan)) {
    return invalid(400, 'ADDON_NOT_AVAILABLE', where, `Add-on ${name} is not available for plan ${plan}`);
  }
  const { minQuantity = 1, maxQuantity = Infinity, quantityStep = 1 } = addOn.subscriptionConstraints ?? {};
  const valid = Number.isInteger(quantity) && quantity >= minQuantity && quantity <= maxQuantity && quantity % quantityStep === 0;
  if (!valid) {
    return invalid(400, 'QUANTITY_OUT_OF_RANGE', where,
      `Add-on ${name} quantity ${quantity} is not valid. It must be between ${minQuantity} and ${maxQuantity}, and a multiple of ${quantityStep}`);
  }
  return null;
}

function invalid(status, code, path, reason) {
  const message = `${reason} in the request organization`;
  return { status, body: { error: `Invalid subscription: ${message}`, errors: [{ code, service: path.split('.')[1], path, message }] } };
}

module.exports = { validateSubscription };
