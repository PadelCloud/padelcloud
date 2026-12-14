const path = require('node:path');

const DEFAULT_PRICING_FILE = path.join(__dirname, '..', '..', 'PadelCloud.yml');
const DEFAULT_PORT = 5403;

/** The only place that reads environment variables. Fails at startup on an invalid value. */
function loadConfig(env = process.env) {
  const port = env.PORT === undefined ? DEFAULT_PORT : Number(env.PORT);
  if (!Number.isInteger(port) || port <= 0) throw new Error(`PORT must be a positive integer, got "${env.PORT}"`);
  return {
    port,
    apiKey: env.SPACE_API_KEY ?? '',
    down: env.MOCK_SPACE_DOWN === 'true',
    pricingFile: env.PRICING_FILE || DEFAULT_PRICING_FILE,
  };
}

module.exports = { loadConfig };
