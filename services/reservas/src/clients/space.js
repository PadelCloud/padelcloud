// SPACE: qué incluye el plan de un club, cuánto valen sus límites y el consumo de los que se
// gastan (infra/pricing/README.md §3). Los nombres van sin el prefijo `padelcloud-`.
const config = require('../config');
const { seguirCircuito } = require('../middlewares/metrics');
const { createHttpClient } = require('./http');

const http = createHttpClient({
  nombre: 'SPACE',
  baseUrl: config.space.url,
  headers: { 'x-api-key': config.space.apiKey },
});
seguirCircuito('space', http.breaker);

const CACHE_MS = 60_000; // como mucho 60 s por club (§3.2): un cambio de plan se nota en un minuto
const conPrefijo = (nombre) => `padelcloud-${nombre}`;
const rutaDe = (clubId, funcionalidad) => `/api/v1/features/${clubId}/${conPrefijo(funcionalidad)}`;

// Sin cuerpo solo consulta: no consume ningún límite del plan.
async function evaluar(clubId, funcionalidad) {
  const { eval: incluida } = await http.post(rutaDe(clubId, funcionalidad));
  return incluida === true;
}

const tieneCancelacionLluvia = (clubId) => evaluar(clubId, 'cancelacionLluvia');

// Payload del pricing token: llega de SPACE por la red interna, basta con decodificarlo.
const tokens = new Map(); // clubId → { payload, hasta }
async function contextoDe(clubId) {
  const guardado = tokens.get(clubId);
  if (guardado && guardado.hasta > Date.now()) return guardado.payload;
  const { pricingToken } = await http.post(`/api/v1/features/${clubId}/pricing-token`);
  const payload = JSON.parse(Buffer.from(pricingToken.split('.')[1], 'base64url').toString());
  tokens.set(clubId, { payload, hasta: Date.now() + CACHE_MS });
  return payload;
}

// Valor de un límite que no se consume (p. ej. antelacionDias), o undefined si no está.
async function limite(clubId, nombre) {
  return (await contextoDe(clubId)).pricingContext?.usageLimits?.[conPrefijo(nombre)];
}

// Comprueba y consume en una sola operación (§3.3). Solo hay consumo si cabe: entonces trae
// `consumptionId`, que hace falta para revertirlo.
async function consumir(clubId, funcionalidad, nombreLimite, cantidad = 1) {
  const clave = conPrefijo(nombreLimite);
  const res = await http.post(rutaDe(clubId, funcionalidad), { [clave]: cantidad });
  return { cabe: res.eval === true, consumptionId: res.consumptionId, limite: res.limit?.[clave] };
}

// Deshace un consumo cuando falla la operación que lo usaba (válido durante 24 h).
async function revertir(clubId, funcionalidad, consumptionId) {
  const query = new URLSearchParams({ revert: 'true', consumptionId });
  await http.post(`${rutaDe(clubId, funcionalidad)}?${query}`);
}

const olvidarCache = () => tokens.clear(); // para los tests

module.exports = { tieneCancelacionLluvia, limite, consumir, revertir, olvidarCache, breaker: http.breaker };
