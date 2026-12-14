const express = require('express');
const jwt = require('jsonwebtoken');
const { findContract } = require('../middlewares');

const TOKEN_TTL_SECONDS = 60 * 60;

module.exports = function featuresRouter({ store, evaluator, signingKey }) {
  const router = express.Router();
  router.param('userId', findContract(store));

  router.post('/:userId', (req, res) => {
    res.json(evaluator.evaluateAll(req.contract, req.query.details === 'true'));
  });

  router.post('/:userId/pricing-token', (req, res) => {
    const payload = evaluator.tokenPayload(req.contract);
    const pricingToken = jwt.sign(payload, signingKey.privateKey, {
      algorithm: 'ES256',
      keyid: 'space-mock',
      expiresIn: TOKEN_TTL_SECONDS,
      issuer: 'space',
      audience: payload.organizationId,
      subject: `urn:space:${payload.organizationId}:${payload.userId}`,
    });
    res.json({ pricingToken });
  });

  router.post('/:userId/:featureId', (req, res) => {
    const { featureId } = req.params;
    if (req.query.revert !== 'true') return res.json(evaluator.evaluate(req.contract, featureId, req.body ?? {}));
    const { consumptionId } = req.query;
    if (!evaluator.revert(req.contract, featureId, consumptionId)) {
      return res.status(404).json({ error: `Consumption ${consumptionId} not found for userId ${req.params.userId} and feature ${featureId}` });
    }
    return res.status(204).end();
  });

  return router;
};
