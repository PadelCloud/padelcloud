// Check obligatorio «CI completa» (workflow ci.yml): espera a que terminen todos los workflows
// lanzados por el PR para su último commit y falla si alguno no ha ido bien.

const OK = ['success', 'skipped', 'neutral'];
const SELF = '.github/workflows/ci.yml';

// Último run de cada workflow (un PR reabierto o reenfocado repite runs para el mismo commit).
function latestPerWorkflow(runs) {
  const latest = new Map();
  for (const run of runs) {
    if (run.path === SELF || run.path?.startsWith(`${SELF}@`)) continue;
    const prev = latest.get(run.workflow_id);
    if (!prev || run.id > prev.id) latest.set(run.workflow_id, run);
  }
  return [...latest.values()];
}

function evaluate(runs) {
  const current = latestPerWorkflow(runs);
  const failed = current.filter((r) => r.status === 'completed' && !OK.includes(r.conclusion));
  const pending = current.filter((r) => r.status !== 'completed');
  if (failed.length) return { state: 'failed', runs: current, failed };
  if (!current.length || pending.length) return { state: 'pending', runs: current, pending };
  return { state: 'passed', runs: current };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForCi({ github, context, core, intervalMs = 20_000 }) {
  const headSha = context.payload.pull_request.head.sha;
  await sleep(intervalMs); // que GitHub haya creado los runs de todos los workflows del evento
  for (;;) {
    const runs = await github.paginate(github.rest.actions.listWorkflowRunsForRepo, {
      ...context.repo,
      head_sha: headSha,
      event: 'pull_request',
      per_page: 100,
    });
    const result = evaluate(runs);
    core.info(result.runs.map((r) => `${r.name}: ${r.status} ${r.conclusion ?? ''}`).join('\n') || 'Aún no hay runs');
    if (result.state === 'failed') {
      return core.setFailed(`CI en rojo: ${result.failed.map((r) => `${r.name} (${r.conclusion})`).join(', ')}`);
    }
    if (result.state === 'passed') return core.info('Todas las CI del commit están en verde.');
    await sleep(intervalMs);
  }
}

module.exports = { evaluate, waitForCi };
