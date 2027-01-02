const config = require('../config');
const AppError = require('../errors/AppError');
const { createHttpClient } = require('./http');

/**
 * Llamadas a SPACE para aplicar el plan del club (infra/pricing/README.md §3). Solo se reenvía el X-Request-Id:
 * SPACE se autentica con `x-api-key` y no usa el JWT. Ningún 4xx es culpa del usuario (API key, club sin contrato,
 * cuerpo mal formado): todos son un fallo de integración → 500. Caído o lento → 503, como el resto de clientes.
 */
const client = createHttpClient({
  name: 'space',
  baseUrl: `${config.space.url}/api/v1/features`,
  headers: { 'x-api-key': config.space.apiKey },
  userErrors: {},
});

// SPACE no tiene infinito: «ilimitado» es 1.000.000 (infra/pricing/README.md, SPHERE).
const ILIMITADO = 1_000_000;

const id = (nombre) => `padelcloud-${nombre}`;
const soloRequestId = ({ requestId } = {}) => ({ requestId });
const ruta = (clubId, funcionalidad) => `/${encodeURIComponent(clubId)}/${id(funcionalidad)}`;

/** Si el plan del club incluye la `funcionalidad`: sin cuerpo, SPACE solo evalúa y no consume nada (§3.1). */
async function tieneFuncionalidad(clubId, funcionalidad, ctx) {
  const res = await client.request({ method: 'POST', path: ruta(clubId, funcionalidad), ctx: soloRequestId(ctx) });
  if (res?.error) {
    console.error(`[${ctx?.requestId ?? '-'}] space: no se ha podido evaluar ${id(funcionalidad)}`, res.error);
    throw new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
  }
  return res?.eval === true;
}

/**
 * Comprueba si cabe 1 más del `limite` de la `funcionalidad` y, si cabe, lo consume en la misma operación (§3.3).
 * → `{ cabe, limite, consumptionId }`. Sin `consumptionId` no se ha consumido nada.
 */
async function consumir(clubId, funcionalidad, limite, ctx) {
  const res = await client.request({
    method: 'POST',
    path: ruta(clubId, funcionalidad),
    body: { [id(limite)]: 1 },
    ctx: soloRequestId(ctx),
  });
  const valor = res?.limit?.[id(limite)];
  return {
    cabe: res?.eval === true,
    limite: valor >= ILIMITADO ? Infinity : (valor ?? null),
    consumptionId: res?.consumptionId ?? null,
  };
}

const esNoEncontrado = (err) => err.status === 500 && err.upstreamStatus === 404;

/** Deshace un consumo (§3.3). Un consumo que SPACE ya no conoce (404) cuenta como deshecho. */
async function revertir(clubId, funcionalidad, consumptionId, ctx) {
  const query = `?revert=true&consumptionId=${encodeURIComponent(consumptionId)}`;
  try {
    await client.request({ method: 'POST', path: `${ruta(clubId, funcionalidad)}${query}`, ctx: soloRequestId(ctx) });
  } catch (err) {
    if (!esNoEncontrado(err)) throw err;
  }
}

module.exports = { tieneFuncionalidad, consumir, revertir, circuit: client.circuit };
