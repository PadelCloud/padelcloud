// Lee el valor de una métrica del registro de clubes. Se pide el módulo en cada llamada: los tests que
// hacen jest.resetModules() (geocoding) cargan un registro nuevo y hay que leer ese, no el primero.
const HISTOGRAM_SAMPLE = /_(count|sum|bucket)$/;

const getRegister = () => require('../../src/metrics').register;

function findMetric(sample) {
  const register = getRegister();
  return register.getSingleMetric(sample) ?? register.getSingleMetric(sample.replace(HISTOGRAM_SAMPLE, ''));
}

const hasLabels = (value, labels) => Object.entries(labels).every(([name, expected]) => String(value.labels[name]) === String(expected));

// Suma de las series de `sample` con esas etiquetas (0 si aún no hay ninguna). Para un histograma,
// `sample` es su `_count` o su `_sum`.
async function metricValue(sample, labels = {}) {
  const { values } = await findMetric(sample).get();
  return values
    .filter((value) => (value.metricName ?? sample) === sample && hasLabels(value, labels))
    .reduce((sum, value) => sum + value.value, 0);
}

module.exports = { metricValue };
