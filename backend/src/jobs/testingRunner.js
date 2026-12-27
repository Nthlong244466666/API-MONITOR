import { prisma } from '../lib/prisma.js';
import { decryptVariable } from '../services/environmentCrypto.js';
import { executeSavedRequest } from '../services/execution.service.js';
import { safeAssertionResults } from '../services/testingRules.js';
import { normalizeWorkflowPolicy, shouldStopOnStepFailure } from '../services/workflowPolicy.js';
import { executeWorkflowStep, publicWorkflowError } from '../services/workflowEngine.js';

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
    await prisma.testRunStep.updateMany({
      where: { runId: row.id, status: 'RUNNING' },
      data: { status: 'FAILED', errorCode: 'WORKER_INTERRUPTED', finishedAt: new Date() },
    });
    await prisma.testRunStep.updateMany({
      where: { runId: row.id, status: 'PENDING' },
      data: { status: 'SKIPPED', skipReason: 'AFTER_FAILURE', finishedAt: new Date() },
    });
    await prisma.testRun.updateMany({
      where: { id: row.id, status: 'RUNNING' },
      data: {
        status: 'FAILED',
        activeRunUserId: null,
        iterationDataCiphertext: null,
        finishedAt: new Date(),
      },
    });
  }
}
async function processRun(id) {
  const claimed = await prisma.testRun.updateMany({
    where: { id, status: 'PENDING' },
    data: { status: 'RUNNING', startedAt: new Date() },
  });
  if (!claimed.count) return;
  const run = await prisma.testRun.findUnique({
    where: { id },
    include: { steps: { orderBy: { position: 'asc' } } },
  });
  if (!run) return;
  let failed = false;
  let canceled = false;
  let stopNow = false;
  // Decrypted environment values and extracted response fields live only for this run.
  const runtimeValues = Object.create(null);
  const isCancelled = async () => {
    if (stopping) return true;
    const row = await prisma.testRun.findUnique({
      where: { id },
      select: { cancelRequested: true, status: true },
    });
    return !row || row.cancelRequested || row.status !== 'RUNNING';
  };
  if (run.environmentId) {
    try {
      const env = await prisma.apiEnvironment.findFirst({
        where: { id: run.environmentId, userId: run.userId },
        select: { variables: { select: { name: true, encryptedValue: true } } },
      });
      if (!env) throw Error('ENVIRONMENT_UNAVAILABLE');
      for (const variable of env.variables)
        runtimeValues[variable.name] = decryptVariable(variable.encryptedValue);
    } catch {
      const first = await prisma.testRunStep.findFirst({
        where: { runId: id, status: 'PENDING' },
        orderBy: { position: 'asc' },
        select: { id: true },
      });
      if (first)
        await prisma.testRunStep.update({
          where: { id: first.id },
          data: { status: 'FAILED', errorCode: 'ENVIRONMENT_UNAVAILABLE', finishedAt: new Date() },
        });
      await prisma.testRunStep.updateMany({
        where: { runId: id, status: 'PENDING' },
        data: { status: 'SKIPPED', skipReason: 'AFTER_FAILURE', finishedAt: new Date() },
      });
      await prisma.testRun.updateMany({
        where: { id, status: 'RUNNING' },
        data: {
          status: 'FAILED',
          activeRunUserId: null,
          iterationDataCiphertext: null,
          finishedAt: new Date(),
        },
      });
      return;
    }
  }
  // Scenario iteration inputs are decrypted only inside the existing Runner.
  // They override Environment values; extracted response values override them per step.
  if (run.iterationDataCiphertext) {
    try {
      const row = JSON.parse(decryptVariable(run.iterationDataCiphertext));
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('DATASET_INVALID');
      for (const [k, v] of Object.entries(row)) {
        if (
          !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) ||
          ['__proto__', 'prototype', 'constructor'].includes(k) ||
          typeof v !== 'string'
        )
          throw Error('DATASET_INVALID');
        runtimeValues[k] = v;
      }
    } catch {
      const first = await prisma.testRunStep.findFirst({
        where: { runId: id, status: 'PENDING' },
        orderBy: { position: 'asc' },
        select: { id: true },
      });
      if (first)
        await prisma.testRunStep.update({
          where: { id: first.id },
          data: { status: 'FAILED', errorCode: 'SCENARIO_DATASET_UNAVAILABLE', finishedAt: new Date() },
        });
      await prisma.testRunStep.updateMany({
        where: { runId: id, status: 'PENDING' },
        data: { status: 'SKIPPED', finishedAt: new Date() },
      });
      await prisma.testRun.updateMany({
        where: { id, status: 'RUNNING' },
        data: {
          status: 'FAILED',
          activeRunUserId: null,
          iterationDataCiphertext: null,
          finishedAt: new Date(),
        },
      });
      return;
    }
  }
  try {
    for (const step of run.steps) {
      if (await isCancelled()) {
        if (stopping) failed = true;
        else canceled = true;
        break;
      }
      if (stopNow) break;
      const policy = normalizeWorkflowPolicy(step.workflowPolicy);
      const claimedStep = await prisma.testRunStep.updateMany({
        where: { id: step.id, status: 'PENDING' },
        data: { status: 'RUNNING', startedAt: new Date() },
      });
      if (!claimedStep.count) continue;
      try {
        const outcome = await executeWorkflowStep({
          policy,
          method: step.method,
          values: runtimeValues,
          isCancelled,
          execute: async () => {
            const request = await prisma.apiRequest.findFirst({
              where: { id: step.requestId, project: { is: { workspace: { is: { ownerId: run.userId } } } } },
              select: {
                id: true,
                projectId: true,
                updatedAt: true,
                method: true,
                project: { select: { workspaceId: true } },
              },
            });
            if (!request) throw Object.assign(Error('Request unavailable'), { code: 'REQUEST_NOT_FOUND' });
            // Preserve v4.1-B immutable request revision guarantee for each retry attempt.
            if (
              request.updatedAt.getTime() !== step.requestUpdatedAt.getTime() ||
              request.method !== step.method
            )
              throw Object.assign(Error('Request changed after queueing'), { code: 'REQUEST_CHANGED' });
            // Slot acquisition never sends the request. A queue timeout can safely
            // retry without replaying non-idempotent POST/DELETE requests.
            for (;;) {
              if (await isCancelled())
                throw Object.assign(new Error('WORKFLOW_CANCELLED'), { code: 'WORKFLOW_CANCELLED' });
              try {
                return await executeSavedRequest(
                  run.userId,
                  request.project.workspaceId,
                  request.projectId,
                  request.id,
                  {
                    values: runtimeValues,
                    extractRules: Array.isArray(step.extractRules) ? step.extractRules : [],
                    urlTemplate: step.urlTemplate,
                    expectedUpdatedAt: step.requestUpdatedAt.getTime(),
                    expectedMethod: step.method,
                    backgroundSlot: { shouldCancel: isCancelled },
                  },
                );
              } catch (error) {
                if (error?.code !== 'EXECUTION_QUEUE_TIMEOUT') throw error;
                // Capacity is still unavailable. Requeue rather than recording
                // an API execution failure or losing the workflow state.
              }
            }
          },
          onAttempt: async (entries) => {
            await prisma.testRunStep.update({
              where: { id: step.id },
              data: { attempts: entries.length, retryLog: entries },
            });
          },
        });
        if (outcome.kind === 'SKIPPED') {
          await prisma.testRunStep.update({
            where: { id: step.id },
            data: { status: 'SKIPPED', skipReason: 'CONDITION_FALSE', finishedAt: new Date() },
          });
          continue;
        }
        if (outcome.kind === 'BLOCKED') {
          failed = true;
          stopNow = true;
          await prisma.testRunStep.update({
            where: { id: step.id },
            data: { status: 'FAILED', errorCode: 'CONDITION_NOT_MET', finishedAt: new Date() },
          });
          continue;
        }
        if (outcome.passed) Object.assign(runtimeValues, outcome.result?.workflowValues ?? {});
        else {
          failed = true;
          stopNow = shouldStopOnStepFailure(run.stopOnFailure, policy);
        }
        await prisma.testRunStep.update({
          where: { id: step.id },
          data: {
            status: outcome.passed ? 'PASSED' : 'FAILED',
            httpStatus: outcome.result?.statusCode ?? null,
            responseTimeMs: outcome.result?.responseTimeMs ?? null,
            executionId: outcome.result?.executionId ?? null,
            errorCode: outcome.errorCode,
            assertions: safeAssertionResults(outcome.result?.assertionResults),
            attempts: outcome.attempts.length,
            retryLog: outcome.attempts,
            finishedAt: new Date(),
          },
        });
      } catch (error) {
        if (error?.code === 'WORKFLOW_CANCELLED') {
          if (stopping) failed = true;
          else canceled = true;
          break;
        }
        failed = true;
        stopNow = shouldStopOnStepFailure(run.stopOnFailure, policy);
        await prisma.testRunStep.update({
          where: { id: step.id },
          data: { status: 'FAILED', errorCode: publicWorkflowError(error?.code), finishedAt: new Date() },
        });
      }
    }
  } catch (error) {
    failed = true;
    console.error('[TEST RUN]', id, publicWorkflowError(error?.code));
  } finally {
    await prisma.testRunStep.updateMany({
      where: { runId: id, status: 'PENDING' },
      data: {
        status: canceled ? 'CANCELLED' : 'SKIPPED',
        skipReason: canceled ? 'CANCELLED' : 'AFTER_FAILURE',
        finishedAt: new Date(),
      },
    });
    await prisma.testRunStep.updateMany({
      where: { runId: id, status: 'RUNNING' },
      data: {
        status: canceled ? 'CANCELLED' : 'FAILED',
        errorCode: canceled ? null : 'WORKER_INTERRUPTED',
        finishedAt: new Date(),
      },
    });
    const final = await prisma.testRunStep.findMany({ where: { runId: id }, select: { status: true } });
    const latest = await prisma.testRun.findUnique({ where: { id }, select: { cancelRequested: true } });
    const status =
      canceled || latest?.cancelRequested
        ? 'CANCELLED'
        : failed || final.some((s) => s.status === 'FAILED')
          ? 'FAILED'
          : 'PASSED';
    await prisma.testRun.updateMany({
      where: { id, status: 'RUNNING' },
      data: { status, activeRunUserId: null, iterationDataCiphertext: null, finishedAt: new Date() },
    });
  }
}
export async function testingTick() {
  if (stopping || ticking || active.size >= MAX_ACTIVE) return;
  ticking = true;
  try {
    const next = await prisma.testRun.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: MAX_ACTIVE - active.size,
      select: { id: true },
    });
    for (const row of next) {
      if (stopping) break;
      const task = processRun(row.id)
        .catch((e) => console.error('[TEST WORKER]', e?.code ?? 'UNEXPECTED'))
        .finally(() => active.delete(task));
      active.add(task);
    }
  } catch (error) {
    console.error('[TEST WORKER]', error?.code ?? 'UNEXPECTED');
  } finally {
    try {
      const { processScenarioQueue } = await import('../services/scenarios.service.js');
      await processScenarioQueue();
    } catch (e) {
      console.error('[SCENARIO WORKER]', e?.code ?? 'UNEXPECTED');
    }
    ticking = false;
  }
}
export function enqueueTestRun(_id) {
  void testingTick();
}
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
