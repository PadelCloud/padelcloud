const { randomBytes } = require('node:crypto');
const { isRenewable } = require('./pricing');
const SEED = require('./seed.json');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Like addMonths from date-fns, which SPACE uses: if the day does not exist in the target month,
 * it is clamped to that month's last day (Jan 31 + 1 month = Feb 28). In UTC, as SPACE in Docker.
 */
function addMonths(date, months) {
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

function objectId() {
  return randomBytes(12).toString('hex');
}

function createStore(pricing) {
  const contracts = new Map();
  const consumptions = new Map();

  function usageLevelsFor(start, consumed = {}) {
    const levels = {};
    for (const limit of Object.keys(pricing.usageLimits).filter((name) => isRenewable(pricing, name))) {
      levels[limit] = { resetTimeStamp: addMonths(start, 1).toISOString(), consumed: consumed[limit] ?? 0 };
    }
    return { [pricing.service]: levels };
  }

  function billingPeriodFor(start, { autoRenew = true, renewalDays = 30 } = {}) {
    return { startDate: start.toISOString(), endDate: new Date(start.getTime() + renewalDays * DAY_MS).toISOString(), autoRenew, renewalDays };
  }

  function create({ userContact, billingPeriod, subscriptionPlans, subscriptionAddOns }, consumed) {
    const start = new Date();
    const contract = {
      userContact,
      billingPeriod: billingPeriodFor(start, billingPeriod),
      usageLevels: usageLevelsFor(start, consumed),
      organizationId: 'mock-organization',
      contractedServices: { [pricing.service]: pricing.version },
      subscriptionPlans,
      subscriptionAddOns: subscriptionAddOns ?? {},
      synchronizationHistory: [],
      history: [],
      id: objectId(),
      contractVersion: `0-${objectId().slice(0, 16)}`,
    };
    contracts.set(userContact.userId, contract);
    return contract;
  }

  function novate(contract, { subscriptionPlans, subscriptionAddOns }, keepBillingPeriod) {
    contract.history.push({
      startDate: contract.billingPeriod.startDate,
      endDate: new Date().toISOString(),
      contractedServices: contract.contractedServices,
      subscriptionPlans: contract.subscriptionPlans,
      subscriptionAddOns: contract.subscriptionAddOns,
    });
    if (!keepBillingPeriod) contract.billingPeriod = billingPeriodFor(new Date(), contract.billingPeriod);
    contract.subscriptionPlans = subscriptionPlans;
    contract.subscriptionAddOns = subscriptionAddOns ?? {};
    contract.contractVersion = `${contract.history.length}-${objectId().slice(0, 16)}`;
    return contract;
  }

  /** Renewable levels go back to 0 once their resetTimeStamp has passed, as in SPACE. */
  function levels(contract) {
    const now = Date.now();
    for (const level of Object.values(contract.usageLevels[pricing.service])) {
      while (new Date(level.resetTimeStamp).getTime() <= now) {
        level.consumed = 0;
        level.resetTimeStamp = addMonths(level.resetTimeStamp, 1).toISOString();
      }
    }
    return contract.usageLevels[pricing.service];
  }

  function reset() {
    contracts.clear();
    consumptions.clear();
    for (const club of SEED) {
      create({
        userContact: { userId: club.clubId, username: club.username },
        subscriptionPlans: { [pricing.service]: club.plan },
        subscriptionAddOns: club.addOns ? { [pricing.service]: club.addOns } : {},
      }, club.consumed);
    }
  }

  reset();
  return {
    get: (userId) => contracts.get(userId),
    delete: (userId) => contracts.delete(userId),
    create,
    novate,
    levels,
    reset,
    consumptions,
  };
}

module.exports = { createStore };
