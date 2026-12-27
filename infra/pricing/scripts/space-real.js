// Comprueba el SPACE real y le carga los clubes de prueba del mock (README §1, «SPACE real»).
//
//   node --env-file=infra/pricing/.env infra/pricing/scripts/space-real.js check
//   node --env-file=infra/pricing/.env infra/pricing/scripts/space-real.js seed
//
// Lee SPACE_URL y SPACE_API_KEY del entorno. infra/pricing/.env está en .gitignore: la clave
// nunca va al repo. Contra el mock, solo si arranca con una clave fija (README §1, «SPACE real»).
'use strict';

const SEED = require('../mock/src/seed.json');

const SERVICE = 'padelcloud';
// Club efímero de `check`: se crea, se prueba y se borra. No coincide con ningún club de prueba.
const TEMP_CLUB = '65a0000000000000000000ff';

const { SPACE_URL, SPACE_API_KEY } = process.env;
const BASE = (SPACE_URL || '').replace(/\/+$/, '');

async function call(method, path, { body, key = SPACE_API_KEY } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (key) headers['x-api-key'] = key;
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  return { status: res.status, body: json };
}

const contractPath = (clubId) => `/contracts/${clubId}`;
const featurePath = (clubId, feature) => `/features/${clubId}/${SERVICE}-${feature}`;
const subscription = (plan, addOns) => ({
  subscriptionPlans: { [SERVICE]: plan },
  subscriptionAddOns: addOns && Object.keys(addOns).length ? { [SERVICE]: addOns } : {},
});

// Sin pricingToken (401, 404…) devuelve pricingContext null y la respuesta, para que falle solo la
// comprobación que lo usa y se vea por qué.
async function pricingContext(clubId) {
  const response = await call('POST', `/features/${clubId}/pricing-token`);
  const token = response.body?.pricingToken;
  if (typeof token !== 'string') return { pricingContext: null, response };
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}

const usageLimits = (token) => token.pricingContext?.usageLimits ?? token.response;

const consumedReservas = (contract) => contract.usageLevels?.[SERVICE]?.reservasMes?.consumed ?? 0;

// ---------------------------------------------------------------- check

function createChecker() {
  let failures = 0;
  return {
    expect(description, ok, detail) {
      if (!ok) failures += 1;
      console.log(`${ok ? '  ok ' : ' FAIL'}  ${description}${ok || detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
    },
    get failures() {
      return failures;
    },
  };
}

async function checkConnection(c) {
  const health = await call('GET', '/healthcheck', { key: null });
  c.expect('healthcheck responde 200', health.status === 200, health);
  const noKey = await call('POST', featurePath(TEMP_CLUB, 'pistas'), { key: null });
  c.expect('sin x-api-key da 401', noKey.status === 401, noKey);
  const badKey = await call('POST', featurePath(TEMP_CLUB, 'pistas'), { key: 'org_clave_que_no_existe' });
  c.expect('con una clave inventada da 401', badKey.status === 401, badKey);
}

async function checkContractLifecycle(c) {
  const created = await call('POST', '/contracts', {
    body: {
      userContact: { userId: TEMP_CLUB, username: 'Club efímero de space-real check' },
      billingPeriod: { autoRenew: true, renewalDays: 30 },
      ...subscription('basico'),
    },
  });
  c.expect('crear contrato Básico da 201', created.status === 201, created);
  c.expect('el contrato nuevo empieza con 0 reservas', created.body && consumedReservas(created.body) === 0, created.body?.usageLevels);

  const duplicated = await call('POST', '/contracts', {
    body: { userContact: { userId: TEMP_CLUB, username: 'duplicado' }, ...subscription('basico') },
  });
  c.expect('crear el mismo contrato otra vez da 409', duplicated.status === 409, duplicated);

  const torneosBasico = await call('POST', featurePath(TEMP_CLUB, 'torneos'));
  c.expect('Básico: torneos da eval false', torneosBasico.body?.eval === false, torneosBasico);
  const basico = await pricingContext(TEMP_CLUB);
  c.expect('Básico: el pricing token trae maxPistas 2', basico.pricingContext?.usageLimits?.[`${SERVICE}-maxPistas`] === 2, usageLimits(basico));

  const upgraded = await call('PUT', `${contractPath(TEMP_CLUB)}?keepBillingPeriod=true`, {
    body: subscription('pro', { packReservas: 1 }),
  });
  c.expect('pasar a Pro + packReservas da 200', upgraded.status === 200, upgraded);
  const torneosPro = await call('POST', featurePath(TEMP_CLUB, 'torneos'));
  c.expect('Pro: torneos da eval true', torneosPro.body?.eval === true, torneosPro);
  const pro = await pricingContext(TEMP_CLUB);
  c.expect('Pro + packReservas: reservasMes 1500', pro.pricingContext?.usageLimits?.[`${SERVICE}-reservasMes`] === 1500, usageLimits(pro));
}

async function checkConsumption(c) {
  const consumed = await call('POST', featurePath(TEMP_CLUB, 'reservasOnline'), { body: { [`${SERVICE}-reservasMes`]: 1 } });
  c.expect('consumir una reserva da eval true con consumptionId', consumed.body?.eval === true && typeof consumed.body?.consumptionId === 'string', consumed);
  if (!consumed.body?.consumptionId) return;
  const reverted = await call('POST', `${featurePath(TEMP_CLUB, 'reservasOnline')}?revert=true&consumptionId=${consumed.body.consumptionId}`);
  c.expect('revertir el consumo da 204', reverted.status === 204, reverted);
  const unknown = await call('POST', `${featurePath(TEMP_CLUB, 'reservasOnline')}?revert=true&consumptionId=00000000-0000-0000-0000-000000000000`);
  c.expect('revertir un consumptionId desconocido da 404', unknown.status === 404, unknown);
}

async function checkErrors(c) {
  const errorCode = (res) => res.body?.errors?.[0]?.code;
  const packEnPremium = await call('PUT', `${contractPath(TEMP_CLUB)}?keepBillingPeriod=true`, { body: subscription('premium', { packPistas: 1 }) });
  c.expect('pack en Premium da 400 ADDON_NOT_AVAILABLE', packEnPremium.status === 400 && errorCode(packEnPremium) === 'ADDON_NOT_AVAILABLE', packEnPremium);
  const planInventado = await call('PUT', `${contractPath(TEMP_CLUB)}?keepBillingPeriod=true`, { body: subscription('oro') });
  c.expect('plan inexistente da 404 PLAN_NOT_FOUND', planInventado.status === 404 && errorCode(planInventado) === 'PLAN_NOT_FOUND', planInventado);
  const demasiados = await call('PUT', `${contractPath(TEMP_CLUB)}?keepBillingPeriod=true`, { body: subscription('pro', { packPistas: 11 }) });
  c.expect('11 packs da 400 QUANTITY_OUT_OF_RANGE', demasiados.status === 400 && errorCode(demasiados) === 'QUANTITY_OUT_OF_RANGE', demasiados);
  const flag = await call('POST', featurePath(TEMP_CLUB, 'noExiste'));
  c.expect('funcionalidad mal escrita da FLAG_NOT_FOUND', flag.status === 200 && flag.body?.error?.code === 'FLAG_NOT_FOUND', flag);
}

async function checkDeletion(c) {
  const deleted = await call('DELETE', contractPath(TEMP_CLUB));
  c.expect('borrar el contrato da 204', deleted.status === 204, deleted);
  const missing = await call('GET', contractPath(TEMP_CLUB));
  c.expect('después, GET da 404 «Contract with userId … not found»', missing.status === 404 && String(missing.body?.error).startsWith('Contract with userId'), missing);
  const again = await call('DELETE', contractPath(TEMP_CLUB));
  c.expect('borrarlo otra vez da 404', again.status === 404, again);
}

async function check() {
  const c = createChecker();
  console.log(`Comprobando ${BASE} …\n`);
  await checkConnection(c);
  await call('DELETE', contractPath(TEMP_CLUB)); // por si quedó de una ejecución cortada
  try {
    await checkContractLifecycle(c);
    await checkConsumption(c);
    await checkErrors(c);
  } finally {
    await checkDeletion(c);
  }
  console.log(c.failures ? `\n${c.failures} comprobaciones fallan` : '\nTodo como en el README');
  return c.failures ? 1 : 0;
}

// ---------------------------------------------------------------- seed

async function upsertContract({ clubId, username, plan, addOns }) {
  const existing = await call('GET', contractPath(clubId));
  if (existing.status === 404) {
    const res = await call('POST', '/contracts', {
      body: { userContact: { userId: clubId, username }, billingPeriod: { autoRenew: true, renewalDays: 30 }, ...subscription(plan, addOns) },
    });
    return { res, action: 'creado' };
  }
  const res = await call('PUT', `${contractPath(clubId)}?keepBillingPeriod=true`, { body: subscription(plan, addOns) });
  return { res, action: 'actualizado' };
}

// Solo sube el consumo: SPACE no deja bajarlo sin el consumptionId (README §3.3).
async function reachConsumption(club, contract) {
  const target = club.consumed?.reservasMes;
  if (target === undefined) return { ok: true, text: '' };
  const missing = target - consumedReservas(contract);
  if (missing <= 0) return { ok: true, text: `reservasMes ya en ${consumedReservas(contract)}` };
  const res = await call('POST', featurePath(club.clubId, 'reservasOnline'), { body: { [`${SERVICE}-reservasMes`]: missing } });
  if (res.body?.eval === true) return { ok: true, text: `reservasMes ${target}/${target}` };
  return { ok: false, text: `no se pudo consumir: ${res.status} ${JSON.stringify(res.body)}` };
}

async function seed() {
  console.log(`Cargando los clubes de prueba en ${BASE} …\n`);
  let failures = 0;
  for (const club of SEED) {
    const { res, action } = await upsertContract(club);
    if (res.status >= 300) {
      failures += 1;
      console.log(` FAIL  ${club.clubId}  ${club.username}  → ${res.status} ${JSON.stringify(res.body)}`);
      continue;
    }
    const extra = await reachConsumption(club, res.body);
    if (!extra.ok) failures += 1;
    console.log(`${extra.ok ? '  ok ' : ' FAIL'}  ${club.clubId}  ${club.username.padEnd(26)} ${action}${extra.text ? ` · ${extra.text}` : ''}`);
  }
  return failures ? 1 : 0;
}

// ---------------------------------------------------------------- main

const COMMANDS = { check, seed };

async function main() {
  const command = COMMANDS[process.argv[2]];
  if (!command) {
    console.error('Uso: node --env-file=infra/pricing/.env infra/pricing/scripts/space-real.js <check|seed>');
    return 2;
  }
  if (!BASE || !SPACE_API_KEY) {
    console.error('Faltan SPACE_URL o SPACE_API_KEY (ponlas en infra/pricing/.env; ver README §1, «SPACE real»)');
    return 2;
  }
  return command();
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
