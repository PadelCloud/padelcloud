const { register } = require('../../src/middlewares/metrics');

// Valor actual de una serie de Prometheus (0 si aún no existe).
async function metricValue(name, labels = {}) {
  const { values } = await register.getSingleMetric(name).get();
  const match = values.find((v) => Object.entries(labels).every(([k, val]) => v.labels[k] === val));
  return match?.value ?? 0;
}

module.exports = { metricValue };
