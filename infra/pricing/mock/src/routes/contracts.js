const express = require('express');
const { validateSubscription } = require('../subscription');
const { findContract } = require('../middlewares');

module.exports = function contractsRouter({ pricing, store }) {
  const router = express.Router();

  router.post('/', (req, res) => {
    const userId = req.body?.userContact?.userId;
    if (!userId || !req.body.userContact.username) return res.status(422).json({ error: 'The userContact field is required' });
    if (store.get(userId)) return res.status(409).json({ error: `CONFLICT: Contract for user ${userId} already exists` });
    const invalid = validateSubscription(pricing, req.body);
    if (invalid) return res.status(invalid.status).json(invalid.body);
    return res.status(201).json(store.create(req.body));
  });

  router.get('/:userId', findContract(store), (req, res) => {
    store.levels(req.contract);
    res.json(req.contract);
  });

  router.put('/:userId', findContract(store), (req, res) => {
    const invalid = validateSubscription(pricing, req.body ?? {});
    if (invalid) return res.status(invalid.status).json(invalid.body);
    return res.json(store.novate(req.contract, req.body, req.query.keepBillingPeriod === 'true'));
  });

  router.delete('/:userId', findContract(store), (req, res) => {
    store.delete(req.params.userId);
    res.status(204).end();
  });

  return router;
};
