// SPACE: qué incluye el plan de un club (infra/pricing/README.md §3.1).
const config = require('../config');
const { createHttpClient } = require('./http');

const http = createHttpClient({
  nombre: 'SPACE',
  baseUrl: config.space.url,
  headers: { 'x-api-key': config.space.apiKey },
});

// Sin cuerpo solo consulta: no consume ningún límite del plan.
async function tieneCancelacionLluvia(clubId) {
  const { eval: incluida } = await http.post(`/api/v1/features/${clubId}/padelcloud-cancelacionLluvia`);
  return incluida === true;
}

module.exports = { tieneCancelacionLluvia, breaker: http.breaker };
