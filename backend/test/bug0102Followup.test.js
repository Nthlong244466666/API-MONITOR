// BUG-01 follow-up regression tests: no real DB/network; actual source is loaded
// with injected test doubles to prove retry classification and worker fairness.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = rel => readFileSync(fileURLToPath(new URL('../src/' + rel, import.meta.url)), 'utf8');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (condition, ms = 1000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await condition()) return;
    await sleep(5);
  }
  throw new Error('Timed out waiting for fixture');
};
const withCode = code => Object.assign(new Error(code), { code });

function loadTransaction(prisma) {
  const s = source('lib/transaction.js')
    .replace(/^import .*?;\s*$/gm, '')
    .replace(/export (async function|function)/g, '$1');
  class HttpError extends Error {
    constructor(status, code, message) { super(message); this.status = status; this.code = code; }
  }
  return new Function('prisma', 'HttpError', `${s}\nreturn {isRetryableTransactionError, withSerializableTransaction};`)(prisma, HttpError);
}

function loadScheduler(prisma, runClaimedMonitor) {
  const s = source('jobs/monitorScheduler.js')
    .replace(/^import .*?;\s*$/gm, '')
    .replace(/export (async function|function)/g, '$1');
  return new Function('prisma', 'runClaimedMonitor', 'nextDueTime',
    `${s}\nreturn {schedulerTick, stopMonitorScheduler, monitorSchedulerInfo};`)(
    prisma, runClaimedMonitor, (now, seconds) => new Date(now.getTime() + seconds * 1000));
}

function loadMonitorRunner(prisma, withSerializableTransaction) {
  const s = source('services/monitorRunner.service.js')
    .replace(/^import .*?;\s*$/gm, '')
    .replace(/export (async function|function)/g, '$1');
  const impl = {
    prisma, withSerializableTransaction,
    queueTelegramForNotification: async () => {},
    decryptRequestForExecution: request => request,
    safeHttpRequest: async () => ({statusCode: 200, responseTimeMs: 2, responseBody: '{}', responseHeaders: {}}),
    parseMockUrl: () => null, dispatchMockRequest: async () => { throw Error('not a mock'); },
    evaluateAssertions: () => ({isSuccess: true}), validateTargetUrl: () => {},
    UnsafeTargetError: class UnsafeTargetError extends Error {},
    withExecutionSlot: async (_owner, callback) => callback(),
    safeFailureCode: () => 'NETWORK_ERROR',
    stateAfterCheck: () => ({status: 'UP', consecutiveFailures: 0, consecutiveSuccesses: 1}),
    incidentEvent: () => null, incidentReason: () => null, notificationMessage: () => null,
  };
  return new Function(...Object.keys(impl), `${s}\nreturn {runClaimedMonitor};`)(...Object.values(impl));
}

test('BUG-01: Prisma 7 nested adapter SQLSTATE and legacy conflict codes are retryable', () => {
  const {isRetryableTransactionError: retryable} = loadTransaction({});
  for (const err of [
    {code: 'P2034'}, {code: '40001'}, {sqlState: '40P01'},
    {meta: {sqlState: '40001'}},
    {meta: {driverAdapterError: {cause: {originalCode: '40001'}}}},
    {cause: {meta: {driverAdapterError: {cause: {code: '40P01'}}}}},
    {meta: {driverAdapterError: {cause: {sqlState: '40001'}}}},
  ]) assert.equal(retryable(err), true);
  assert.equal(retryable({code: 'P2002'}), false);
  assert.equal(retryable({message: '40001 transaction failed, but code is unrelated', code: 'P2002'}), false);
});

test('BUG-01: bounded, full-transaction retry succeeds after wrapped conflicts', async () => {
  let tries = 0, committed = 0;
  const prisma = {$transaction: async (fn, opts) => {
    assert.equal(opts.isolationLevel, 'Serializable');
    tries++;
    if (tries <= 2) throw {meta: {driverAdapterError: {cause: {originalCode: '40001'}}}};
    const result = await fn({}); committed++; return result;
  }};
  const {withSerializableTransaction} = loadTransaction(prisma);
  assert.equal(await withSerializableTransaction(async () => 'saved'), 'saved');
  assert.equal(tries, 3);
  assert.equal(committed, 1);
});

test('BUG-01: persistent SQL conflict reports bounded 409; never spins', async () => {
  let attempts = 0;
  const prisma = {$transaction: async () => { attempts++; throw {meta: {driverAdapterError: {cause: {code: '40P01'}}}}; }};
  const {withSerializableTransaction} = loadTransaction(prisma);
  await assert.rejects(() => withSerializableTransaction(async () => {}),
    err => err.code === 'TRANSACTION_CONFLICT' && err.status === 409);
  assert.equal(attempts, 3);
});

test('BUG-01: two concurrent Monitor commits both survive wrapped serialization conflicts', async () => {
  const owner = 'test-owner';
  const monitorOf = id => ({id, isEnabled: true, timeoutMs: 1000,
    request: {id: 'request-'+id, method: 'GET', url: 'https://example.com', headers: {}, body: null,
      project: {workspace: {ownerId: owner}}, assertions: []}});
  const monitors = new Map([['m1', monitorOf('m1')], ['m2', monitorOf('m2')]]);
  let attempts = 0; const checks = [];
  const prisma = {
    monitor: {findUnique: async ({where}) => monitors.get(where.id)},
    $transaction: async (fn) => {
      attempts++;
      const temporary = [];
      const tx = {
        monitor: {
          findUnique: async ({where}) => ({...monitors.get(where.id), status: 'UNKNOWN',
            consecutiveFailures: 0, consecutiveSuccesses: 0, failureThreshold: 1, recoveryThreshold: 1}),
          update: async () => {},
        },
        incident: {findFirst: async () => null},
        monitorCheck: {create: async ({data}) => {
          temporary.push(data); return {id: 'check-'+attempts, checkedAt: new Date(),
            statusCode: data.statusCode, isSuccess: data.isSuccess};
        }},
      };
      const value = await fn(tx);
      if (attempts <= 2) throw {meta: {driverAdapterError: {cause: {originalCode: '40001'}}}};
      checks.push(...temporary);
      return value;
    },
  };
  const {withSerializableTransaction} = loadTransaction(prisma);
  const {runClaimedMonitor} = loadMonitorRunner(prisma, withSerializableTransaction);
  await Promise.all([runClaimedMonitor('m1'), runClaimedMonitor('m2')]);
  assert.equal(checks.length, 2);
  assert.equal(attempts, 4);
  assert.ok(checks.every(item => item.statusCode === 200 && item.isSuccess));
});

function schedulerFixture() {
  const now = new Date('2026-12-24T00:00:00.000Z');
  const rows = [...Array.from({length:20}, (_,i) => ({id: 'A-'+i,
    owner: 'A', nextCheckAt: new Date(now.getTime()-1000), intervalSeconds: 600,
    isEnabled: true})), {id: 'B-0', owner: 'B', nextCheckAt: new Date(now.getTime()-1000),
    intervalSeconds:600, isEnabled:true}];
  let queries = [];
  const prisma = {monitor: {
    findMany: async ({where, take}) => {
      queries.push(where);
      const excluded = where.request?.is?.project?.is?.workspace?.is?.ownerId?.notIn ?? [];
      return rows.filter(r => r.isEnabled && r.nextCheckAt <= now && !excluded.includes(r.owner))
        .slice(0,take).map(r => ({...r, request: {project: {workspace: {ownerId: r.owner}}}}));
    },
    updateMany: async ({where, data}) => {
      const r = rows.find(row => row.id === where.id && row.isEnabled &&
        row.nextCheckAt.getTime() === where.nextCheckAt.getTime());
      if (!r) return {count: 0};
      r.nextCheckAt = data.nextCheckAt;
      return {count: 1};
    },
  }};
  return {now, rows, prisma, queries: () => queries};
}

test('BUG-01: 20 slow monitors by A cannot occupy all four worker slots; B launches', async () => {
  const f=schedulerFixture(); const started=[]; const releases=[];
  const running=async id => {started.push(id); await new Promise(resolve => releases.push(resolve));};
  const scheduler=loadScheduler(f.prisma,running);
  await scheduler.schedulerTick({now:f.now});
  await until(() => started.length === 4);
  assert.equal(started.filter(id => id.startsWith('A-')).length,3);
  assert.equal(started.filter(id => id.startsWith('B-')).length,1);
  assert.equal(scheduler.monitorSchedulerInfo().activeJobs,4);
  for(const release of releases) release();
  await scheduler.stopMonitorScheduler();
});

test('BUG-01: saturated A is excluded in SQL query on next tick so B is not hidden', async () => {
  const f = schedulerFixture(); f.rows.find(x=>x.id==='B-0').nextCheckAt=new Date(f.now.getTime()+1000);
  const started=[], releases=[];
  const runner=async id=>{started.push(id);await new Promise(resolve=>releases.push(resolve));};
  const scheduler=loadScheduler(f.prisma, runner);
  await scheduler.schedulerTick({now:f.now});
  assert.equal(started.length,3);
  // A has 3 occupied worker slots; all 20 A jobs are due earlier than B.
  f.rows.find(x=>x.id==='B-0').nextCheckAt=new Date(f.now.getTime()-500);
  await scheduler.schedulerTick({now:f.now});
  await until(()=>started.includes('B-0'));
  assert.ok(f.queries().at(-1).request.is.project.is.workspace.is.ownerId.notIn.includes('A'));
  for(const release of releases) release();
  await scheduler.stopMonitorScheduler();
});

test('BUG-01: exhausted transaction conflict requeues claimed interval, not silently lost', async () => {
  const f=schedulerFixture(); const original=f.rows[0].nextCheckAt.getTime();
  const scheduler=loadScheduler(f.prisma,async()=>{throw withCode('TRANSACTION_CONFLICT')});
  await scheduler.schedulerTick({now:f.now});
  await until(()=>f.rows[0].nextCheckAt.getTime()===original);
  await scheduler.stopMonitorScheduler();
  assert.equal(f.rows[0].nextCheckAt.getTime(),original);
});
