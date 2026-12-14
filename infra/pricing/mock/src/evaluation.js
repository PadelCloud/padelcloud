const { randomUUID } = require('node:crypto');
const { contextFor, trackedLimits, evaluateExpression } = require('./pricing');

const REVERT_WINDOW_MS = 24 * 60 * 60 * 1000;

function createEvaluator(pricing, store) {
  const id = (name) => `${pricing.service}-${name}`;
  const prefixed = (object) => Object.fromEntries(Object.entries(object).map(([name, value]) => [id(name), value]));

  function contexts(contract) {
    const service = pricing.service;
    const pricingContext = contextFor(pricing, contract.subscriptionPlans[service], contract.subscriptionAddOns[service]);
    const subscriptionContext = Object.fromEntries(
      Object.entries(store.levels(contract)).map(([limit, level]) => [limit, level.consumed]),
    );
    return { pricingContext, subscriptionContext };
  }

  function result(evaluation, tracked, limits, used, extra = {}) {
    if (tracked.length === 0) return { eval: evaluation, limit: null, used: null, error: null, ...extra };
    return { eval: evaluation, limit: limits, used, error: null, ...extra };
  }

  function evaluate(contract, featureId, amounts = {}) {
    const name = featureId.startsWith(`${pricing.service}-`) ? featureId.slice(pricing.service.length + 1) : null;
    const feature = name && pricing.features[name];
    if (!feature) {
      return { eval: false, limit: null, used: null, error: { code: 'FLAG_NOT_FOUND', message: `Feature ${featureId} not found in "pricingContext".` } };
    }
    const { pricingContext, subscriptionContext } = contexts(contract);
    const tracked = trackedLimits(feature);
    const limits = Object.fromEntries(tracked.map((limit) => [id(limit), pricingContext.usageLimits[limit]]));
    const used = Object.fromEntries(tracked.map((limit) => [id(limit), subscriptionContext[limit] ?? 0]));
    const requested = tracked.filter((limit) => amounts[id(limit)] !== undefined);

    const evaluation = evaluateExpression({ ...feature, name }, pricingContext, subscriptionContext);
    if (requested.length === 0) return result(evaluation, tracked, limits, used);
    return consume({ contract, featureId, enabled: evaluation, tracked, limits, used }, requested, amounts);
  }

  /**
   * Consumes atomically, as SPACE does: only if the feature evaluates to true before consuming and every
   * positive amount stays within its limit. Negative amounts are applied too, never going below zero.
   */
  function consume({ contract, featureId, enabled, tracked, limits, used }, requested, amounts) {
    const after = { ...used };
    for (const limit of requested) after[id(limit)] = used[id(limit)] + amounts[id(limit)];
    const fits = requested.every((limit) => amounts[id(limit)] <= 0 || after[id(limit)] <= limits[id(limit)]);
    if (!enabled || !fits) return result(false, tracked, limits, after);

    const levels = store.levels(contract);
    for (const limit of requested) {
      levels[limit].consumed = Math.max(0, levels[limit].consumed + amounts[id(limit)]);
      after[id(limit)] = levels[limit].consumed;
    }
    const consumptionId = randomUUID();
    store.consumptions.set(consumptionId, { userId: contract.userContact.userId, featureId, amounts: pick(amounts, requested.map(id)), at: Date.now() });
    return result(true, tracked, limits, after, { consumptionId });
  }

  function revert(contract, featureId, consumptionId) {
    const consumption = store.consumptions.get(consumptionId);
    const userId = contract.userContact.userId;
    if (!consumption || consumption.userId !== userId || consumption.featureId !== featureId) return false;
    if (Date.now() - consumption.at > REVERT_WINDOW_MS) return false;
    const levels = store.levels(contract);
    for (const [limitId, amount] of Object.entries(consumption.amounts)) {
      const level = levels[limitId.slice(pricing.service.length + 1)];
      level.consumed = Math.max(0, level.consumed - amount);
    }
    store.consumptions.delete(consumptionId);
    return true;
  }

  function evaluateAll(contract, details) {
    const evaluable = Object.keys(pricing.features).filter((name) => pricing.features[name].valueType === 'BOOLEAN');
    return Object.fromEntries(evaluable.map((name) => {
      const evaluation = evaluate(contract, id(name));
      return [id(name), details ? evaluation : evaluation.eval];
    }));
  }

  function tokenPayload(contract) {
    const service = pricing.service;
    const { pricingContext, subscriptionContext } = contexts(contract);
    return {
      userId: contract.userContact.userId,
      organizationId: contract.organizationId,
      features: evaluateAll(contract, true),
      pricingContext: { features: prefixed(pricingContext.features), usageLimits: prefixed(pricingContext.usageLimits) },
      subscriptionContext: prefixed(subscriptionContext),
      subscription: {
        contractedServices: contract.contractedServices,
        subscriptionPlans: contract.subscriptionPlans,
        subscriptionAddOns: contract.subscriptionAddOns[service] ? { [service]: contract.subscriptionAddOns[service] } : {},
        contractVersion: contract.contractVersion,
      },
    };
  }

  return { evaluate, revert, evaluateAll, tokenPayload };
}

function pick(object, keys) {
  return Object.fromEntries(keys.map((key) => [key, object[key]]));
}

module.exports = { createEvaluator };
