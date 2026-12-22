import { prisma } from '../lib/prisma.js';
import { decryptVariable } from '../services/environmentCrypto.js';
import { executeSavedRequest } from '../services/execution.service.js';
import { safeAssertionResults } from '../services/testingRules.js';

let timer = null;
let ticking = false;
const active = new Set();
const MAX_ACTIVE = 2;
let stopping = false;

export async function recoverInterruptedTestRuns() {
  // Never replay a non-idempotent POST/DELETE after a restart. Mark the
  // interrupted run FAILED; the user can explicitly run it again.
  const stale = await prisma.testRun.findMany({ where: { status: 'RUNNING' }, select: { id: true } });
  for (const row of stale) {
    await prisma.testRunStep.updateMany({ where: { runId: row.id, status: 'RUNNING' }, data: { status: 'FAILED', errorCode: 'WORKER_INTERRUPTED', finishedAt: new Date() } });
    await prisma.testRunStep.updateMany({ where: { runId: row.id, status: 'PENDING' }, data: { status: 'SKIPPED', finishedAt: new Date() } });
    await prisma.testRun.updateMany({ where: { id: row.id, status: 'RUNNING' }, data: { status: 'FAILED', activeRunUserId: null, finishedAt: new Date() } });
  }
}
async function processRun(id) {
  const claimed = await prisma.testRun.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'RUNNING', startedAt: new Date() } });
  if (!claimed.count) return;
  const run = await prisma.testRun.findUnique({ where: { id }, include: { steps: { orderBy: { position: 'asc' } } } });
  if (!run) return;
  let failed = false;
  let canceled = false;
  // Only in-memory variables for the duration of this run.
  const runtimeValues = Object.create(null);
  if (run.environmentId) {
    try {
      const env = await prisma.apiEnvironment.findFirst({
        where: { id: run.environmentId, userId: run.userId },
        select: { variables: { select: { name: true, encryptedValue: true } } },
      });
      if (!env) throw new Error('ENVIRONMENT_UNAVAILABLE');
      for (const variable of env.variables) runtimeValues[variable.name] = decryptVariable(variable.encryptedValue);
    } catch {
      const first = await prisma.testRunStep.findFirst({ where: { runId: id, status: 'PENDING' }, orderBy: { position: 'asc' }, select: { id: true } });
      if (first) await prisma.testRunStep.update({ where: { id: first.id }, data: { status: 'FAILED', errorCode: 'ENVIRONMENT_UNAVAILABLE', finishedAt: new Date() } });
      await prisma.testRunStep.updateMany({ where: { runId: id, status: 'PENDING' }, data: { status: 'SKIPPED', finishedAt: new Date() } });
      await prisma.testRun.updateMany({ where: { id, status: 'RUNNING' }, data: { status: 'FAILED', activeRunUserId: null, finishedAt: new Date() } });
      return;
    }
  }
  try {
    for (const step of run.steps) {
      const current = await prisma.testRun.findUnique({ where: { id }, select: { cancelRequested: true } });
      if (stopping) { failed = true; break; }
      if (!current || current.cancelRequested) { canceled = true; break; }
      if (failed && run.stopOnFailure) break;
      const claimedStep = await prisma.testRunStep.updateMany({ where: { id: step.id, status: 'PENDING' }, data: { status: 'RUNNING', startedAt: new Date() } });
      if (!claimedStep.count) continue;
      let result;
      try {
        const request = await prisma.apiRequest.findFirst({ where: { id: step.requestId, project: { is: { workspace: { is: { ownerId: run.userId } } } } }, select: { id: true, projectId: true, updatedAt: true, method: true, project: { select: { workspaceId: true } } } });
        if (!request) throw Object.assign(new Error('Request unavailable'), { code: 'REQUEST_NOT_FOUND' });
        // Do not silently execute a different revision of a saved request.
        // v4.1 will introduce explicit immutable workflow definitions.
        if (request.updatedAt.getTime() !== step.requestUpdatedAt.getTime() || request.method !== step.method)
          throw Object.assign(new Error('Request changed after queueing'), { code: 'REQUEST_CHANGED' });
        result = await executeSavedRequest(run.userId, request.project.workspaceId, request.projectId, request.id, {
          values: runtimeValues,
          extractRules: Array.isArray(step.extractRules) ? step.extractRules : [],
          urlTemplate: step.urlTemplate,
        });
        if (result.isSuccess) Object.assign(runtimeValues, result.workflowValues ?? {});
        failed = !result.isSuccess;
        await prisma.testRunStep.update({ where: { id: step.id }, data: { status: result.isSuccess ? 'PASSED' : 'FAILED', httpStatus: result.statusCode, responseTimeMs: result.responseTimeMs, executionId: result.executionId, errorCode: result.errorMessage?.slice(0, 80) ?? null, assertions: safeAssertionResults(result.assertionResults), finishedAt: new Date() } });
      } catch (err) {
        failed = true;
        const allowed = new Set(['REQUEST_NOT_FOUND', 'UNSAFE_TARGET', 'EXECUTION_BUSY', 'RATE_LIMITED', 'INVALID_REQUEST_CONFIG', 'REQUEST_CHANGED', 'VARIABLE_MISSING', 'VARIABLE_UNRESOLVED']);
        await prisma.testRunStep.update({ where: { id: step.id }, data: { status: 'FAILED', errorCode: allowed.has(err?.code) ? err.code : 'EXECUTION_FAILED', finishedAt: new Date() } });
      }
    }
  } catch (err) {
    failed = true;
    console.error('[TEST RUN]', id, err?.code ?? 'UNEXPECTED');
  } finally {
    await prisma.testRunStep.updateMany({ where: { runId: id, status: 'PENDING' }, data: { status: canceled ? 'CANCELLED' : 'SKIPPED', finishedAt: new Date() } });
    await prisma.testRunStep.updateMany({ where: { runId: id, status: 'RUNNING' }, data: { status: 'FAILED', errorCode: 'WORKER_INTERRUPTED', finishedAt: new Date() } });
    const final = await prisma.testRunStep.findMany({ where: { runId: id }, select: { status: true } });
    const latest = await prisma.testRun.findUnique({ where: { id }, select: { cancelRequested: true } });
    const status = canceled || latest?.cancelRequested ? 'CANCELLED' : failed || final.some(x => x.status === 'FAILED') ? 'FAILED' : 'PASSED';
    await prisma.testRun.updateMany({ where: { id, status: 'RUNNING' }, data: { status, activeRunUserId: null, finishedAt: new Date() } });
  }
}
export async function testingTick() {
  if (stopping || ticking || active.size >= MAX_ACTIVE) return;
  ticking = true;
  try {
    const next = await prisma.testRun.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: MAX_ACTIVE - active.size, select: { id: true } });
    for (const row of next) {
      if (stopping) break;
      const task = processRun(row.id).catch(e => console.error('[TEST WORKER]', e?.code ?? 'UNEXPECTED')).finally(() => active.delete(task));
      active.add(task);
    }
  } catch (error) { console.error('[TEST WORKER]', error?.code ?? 'UNEXPECTED'); }
  finally { ticking = false; }
}
export function enqueueTestRun(_id) { void testingTick(); }
export async function startTestingWorker() {
  if (timer) return;
  stopping = false;
  await recoverInterruptedTestRuns();
  timer = setInterval(() => void testingTick(), 1200);
  timer.unref?.();
  void testingTick();
}

export async function stopTestingWorker() {
  stopping = true;
  if (timer) clearInterval(timer);
  timer = null;
  // Do not abandon in-flight executions on a normal shutdown.
  await Promise.allSettled([...active]);
}
