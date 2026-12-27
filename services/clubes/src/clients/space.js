// Cliente de SPACE de Clubes (B3). Contrato de SPACE y traducción de sus errores:
// infra/pricing/README.md (§3 evaluar y pricing token, §5 contratos, §6 errores).
const CircuitBreaker = require('opossum');
const AppError = require('../errors/AppError');
const { getConfig } = require('../config');

const SERVICE = 'padelcloud';
const TIMEOUT_MS = 3000;
// SPACE representa «ilimitado» con 1.000.000 (README §2).
const UNLIMITED = 1_000_000;
const ADD_ONS = ['packPistas', 'packReservas'];
// Cuerpo del 404 de SPACE cuando el club no tiene contrato (README §6). Otro 404 es una URL mal puesta.
const CONTRACT_NOT_FOUND = 'Contract with userId';

const spaceId = (name) => `${SERVICE}-${name}`;

// SPACE ha contestado, pero con un código que no es 2xx o con un cuerpo que no es JSON.
class SpaceResponseError extends Error {
  constructor(status, body) {
    super(`SPACE respondió ${status}`);
    this.status = status;
    this.body = body;
  }
}

// Caído es no responder, pasar del timeout o dar un 5xx. Un 4xx es un fallo nuestro (API key,
// id mal escrito, club sin contrato): no abre el breaker, porque reintentar no lo arregla.
const isDown = (err) => !(err instanceof SpaceResponseError) || err.status >= 500;

function headersFor({ body, requestId }) {
  const headers = { 'x-api-key': getConfig().space.apiKey };
  if (requestId) headers['X-Request-Id'] = requestId;
  if (body) headers['Content-Type'] = 'application/json';
  return headers;
}

// Un 200 que no es JSON (p. ej. SPACE_URL apuntando al frontend) es un fallo nuestro, no una caída:
// como SpaceResponseError da 500 y no cuenta para el breaker.
function parseJson(status, text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new SpaceResponseError(status, text);
  }
}

async function send(request) {
  const { method, path, body, allowNotFound } = request;
  const res = await fetch(`${getConfig().space.url}/api/v1${path}`, {
    method,
    headers: headersFor(request),
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 204) return undefined;
  const text = await res.text();
  if (res.ok) return parseJson(res.status, text);
  if (res.status === 404 && allowNotFound && text.includes(CONTRACT_NOT_FOUND)) return undefined;
  throw new SpaceResponseError(res.status, text);
}

// Con 5 llamadas en la ventana y la mitad fallidas, se abre 30 s: en ese tiempo no se llama a SPACE.
const breaker = new CircuitBreaker(send, {
  timeout: false, // el timeout lo pone AbortSignal, que además cancela la petición
  volumeThreshold: 5,
  errorThresholdPercentage: 50,
  resetTimeout: 30_000,
  errorFilter: (err) => !isDown(err),
});
// Se registra el cambio de estado, no cada petición rechazada mientras está abierto.
breaker.on('open', () => console.error('SPACE: circuit breaker abierto, no se llama durante 30 s'));
breaker.on('close', () => console.info('SPACE: circuit breaker cerrado, vuelve a responder'));
const isOpenBreaker = (err) => err.code === 'EOPENBREAKER';

const unavailable = () =>
  new AppError(503, 'SERVICE_UNAVAILABLE', 'El servicio de planes no responde, inténtalo más tarde', [
    { field: 'dependency', message: 'space' },
  ]);

// Fallo de integración, no del usuario: 500 y el detalle solo en el log (README §6).
function integrationError(requestId, detail) {
  console.error(`[${requestId ?? '-'}] SPACE: ${detail}`);
  return new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
}

// Ruta del error en SPACE → campo de nuestra API (subscriptionAddOns.padelcloud.packPistas → addOns.packPistas).
const apiField = (path) =>
  path.replace(`subscriptionPlans.${SERVICE}`, 'plan').replace(`subscriptionAddOns.${SERVICE}.`, 'addOns.');

// SPACE rechaza el plan o los add-ons pedidos con errors[] (README §5): es un error de entrada, 400.
// Un 404 sin errors[] es un club sin contrato y sigue siendo un fallo de integración.
function validationError(err) {
  let errors;
  try {
    errors = JSON.parse(err.body).errors;
  } catch {
    return null;
  }
  if (!Array.isArray(errors) || !errors.length) return null;
  const details = errors.map(({ path, message }) => ({ field: apiField(path ?? ''), message }));
  return new AppError(400, 'VALIDATION_ERROR', 'El plan o los add-ons no son válidos', details);
}

async function call(request) {
  try {
    return await breaker.fire(request);
  } catch (err) {
    const invalid = request.validates && !isDown(err) && validationError(err);
    if (invalid) throw invalid;
    if (isDown(err)) {
      if (!isOpenBreaker(err)) console.error(`[${request.requestId ?? '-'}] SPACE no disponible: ${err.message}`);
      throw unavailable();
    }
    throw integrationError(request.requestId, `${request.method} ${request.path} → ${err.status} ${err.body}`);
  }
}

const clubPath = (clubId) => encodeURIComponent(clubId);

async function evaluateFeature(clubId, feature, { requestId } = {}) {
  const result = await call({ method: 'POST', path: `/features/${clubPath(clubId)}/${spaceId(feature)}`, requestId });
  if (result.error) throw integrationError(requestId, `${spaceId(feature)} → ${result.error.code}`);
  return { allowed: result.eval === true };
}

// El token llega directamente de SPACE por la red interna: basta con leer el payload (README §3.2).
function limitsIn({ pricingToken }) {
  const payload = JSON.parse(Buffer.from(pricingToken.split('.')[1], 'base64url').toString());
  if (!payload.pricingContext?.usageLimits) throw new Error('falta pricingContext.usageLimits');
  return { values: payload.pricingContext.usageLimits, used: payload.subscriptionContext ?? {} };
}

function readLimits(response, requestId) {
  try {
    return limitsIn(response);
  } catch (err) {
    throw integrationError(requestId, `pricing token inesperado: ${err.message}`);
  }
}

async function getLimit(clubId, limit, { requestId } = {}) {
  const response = await call({ method: 'POST', path: `/features/${clubPath(clubId)}/pricing-token`, requestId });
  const { values, used } = readLimits(response, requestId);
  const value = values[spaceId(limit)];
  if (value === undefined) throw integrationError(requestId, `el límite ${spaceId(limit)} no está en el pricing`);
  return { limit: value >= UNLIMITED ? Infinity : value, used: used[spaceId(limit)] ?? null };
}

const toSubscription = (contract) => ({
  plan: contract.subscriptionPlans[SERVICE],
  addOns: Object.fromEntries(ADD_ONS.map((name) => [name, contract.subscriptionAddOns?.[SERVICE]?.[name] ?? 0])),
});

// SPACE da error con un add-on a 0: para quitarlo, no se incluye (README §5).
function contractedAddOns(addOns = {}) {
  const contracted = Object.fromEntries(Object.entries(addOns).filter(([, quantity]) => quantity > 0));
  return Object.keys(contracted).length ? { [SERVICE]: contracted } : {};
}

// Cuándo vuelven a 0 los límites que se consumen: la renovación del contrato (docs/clubes/README.md).
// Todos los planes tienen reservasMes y torneosMes, aunque sean ilimitados.
const RENEWABLE = ['reservasMes', 'torneosMes'];

// null si el contrato no lo trae: solo lo necesita quien programa una bajada (services/suscripcion.js),
// y el plan del club se sigue leyendo bien (lo usa la ficha pública en cada GET).
function renewalOf(contract) {
  const levels = contract.usageLevels?.[SERVICE] ?? {};
  return RENEWABLE.map((name) => levels[name]?.resetTimeStamp).find(Boolean) ?? null;
}

// renovacion es el resetTimeStamp tal cual: puede estar en el pasado (pricing/renewal.js).
async function getContract(clubId, { requestId } = {}) {
  const contract = await call({ method: 'GET', path: `/contracts/${clubPath(clubId)}`, requestId });
  return { ...toSubscription(contract), renovacion: renewalOf(contract) };
}

// nombre es opcional: sin él, el contrato se identifica en SPACE por el clubId.
async function createContract(clubId, { plan, nombre }, { requestId } = {}) {
  const body = {
    userContact: { userId: clubId, username: nombre ?? clubId },
    billingPeriod: { autoRenew: true, renewalDays: 30 },
    subscriptionPlans: { [SERVICE]: plan },
    subscriptionAddOns: {},
  };
  return toSubscription(await call({ method: 'POST', path: '/contracts', body, requestId, validates: true }));
}

// keepBillingPeriod=true: sin él, SPACE reinicia el periodo de facturación (README §5).
async function updateContract(clubId, { plan, addOns }, { requestId } = {}) {
  const body = { subscriptionPlans: { [SERVICE]: plan }, subscriptionAddOns: contractedAddOns(addOns) };
  const path = `/contracts/${clubPath(clubId)}?keepBillingPeriod=true`;
  return toSubscription(await call({ method: 'PUT', path, body, requestId, validates: true }));
}

// Si el contrato ya no existe, la baja ya está hecha: así se puede repetir sin fallar.
async function deleteContract(clubId, { requestId } = {}) {
  await call({ method: 'DELETE', path: `/contracts/${clubPath(clubId)}`, requestId, allowNotFound: true });
}

module.exports = { evaluateFeature, getLimit, getContract, createContract, updateContract, deleteContract };
