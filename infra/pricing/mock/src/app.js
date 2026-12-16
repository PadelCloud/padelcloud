const express = require('express');
const { generateKeyPairSync } = require('node:crypto');
const { loadPricing } = require('./pricing');
const { createStore } = require('./store');
const { createEvaluator } = require('./evaluation');
const contractsRouter = require('./routes/contracts');
const featuresRouter = require('./routes/features');
const controlRouter = require('./routes/control');
const { requireApiKey, failWhenDown } = require('./middlewares');
const { loadConfig } = require('./config');

/** Options default to the configuration of an empty environment; server.js passes the real one. */
function createApp(options = {}) {
  const { apiKey, down, pricingFile } = { ...loadConfig({}), ...options };
  const pricing = loadPricing(pricingFile);
  const store = createStore(pricing);
  const evaluator = createEvaluator(pricing, store);
  const signingKey = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const state = { down };

  const app = express();
  app.use(express.json());
  app.use('/__mock', controlRouter({ state, store }));
  app.use(failWhenDown(state));

  const api = express.Router();
  api.get('/healthcheck', (_req, res) => res.json({ message: 'Service is up and running!', database: 'connected' }));
  api.get('/.well-known/jwks.json', (_req, res) => res.json({ keys: [{ ...signingKey.publicKey.export({ format: 'jwk' }), kid: 'space-mock', alg: 'ES256', use: 'sig' }] }));
  api.use(requireApiKey(apiKey));
  api.use('/contracts', contractsRouter({ pricing, store }));
  api.use('/features', featuresRouter({ store, evaluator, signingKey }));
  app.use('/api/v1', api);

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  return app;
}

module.exports = { createApp };
