// BUG-04: executable regression checks for Mock monitoring dispatch.
// Uses the actual monitor runner source with isolated dependency stubs:
// it never opens sockets, accesses the real DB, or mutates production data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseMockUrl } from '../src/lib/mockEngine.js';
import { validateTargetUrl, UnsafeTargetError } from '../src/lib/ssrfGuard.js';
import { evaluateAssertions } from '../src/services/assertion.service.js';

const runnerPath = fileURLToPath(new URL('../src/services/monitorRunner.service.js', import.meta.url));
const MOCK_SERVER_ID = 'aee11b60-6652-478b-a3e3-a1db0bea11a5';
const MOCK_URL = `https://mock.api-monitor.invalid/${MOCK_SERVER_ID}/ping?check=1`;
const USER_ID = 'owner-a';

function bootRunner({url = MOCK_URL, currentOwner = USER_ID, timeoutMs = 5000, mockResult, manualResponse, mockError} = {}) {
  const calls = { guard: [], network: [], mock: [], check: [], logs: [] };
  const monitor = {
    id: 'monitor-1', isEnabled: true, timeoutMs,
    request: { id: 'request-1', method: 'GET', url, headers: {}, body: null,
      project: { workspace: { ownerId: currentOwner } }, assertions: [] },
  };
  const latest = { id: monitor.id, isEnabled: true, status: 'UP',
    consecutiveFailures: 0, consecutiveSuccesses: 1, failureThreshold: 2, recoveryThreshold: 1,
    request: { project: { workspace: { ownerId: currentOwner } } } };
  const fakePrisma = {
    monitor: {
      findUnique: async ({select}) => select?.timeoutMs ? monitor : latest,
      update: async () => ({}),
    },
    monitorCheck: {
      create: async ({data}) => { calls.check.push(data); return {id:'check-1', ...data}; },
    },
    incident: { findFirst: async () => null },
    $transaction: async (callback) => callback(fakePrisma),
  };
  const implementations = {
    prisma: fakePrisma,
    // Mirror the shared DB transaction helper when loading the runner in isolation.
    withSerializableTransaction: callback => fakePrisma.$transaction(callback),
    queueTelegramForNotification: async () => {},
    decryptRequestForExecution: (input) => ({...input}),
    safeHttpRequest: async (target) => {
      calls.network.push(target);
      return manualResponse ?? {statusCode:200, responseTimeMs:6, responseHeaders:{}, responseBody:'{"ok":true}'};
    },
    parseMockUrl,
    dispatchMockRequest: async (userId, target) => {
      calls.mock.push({userId, target});
      if (mockError) throw mockError;
      return mockResult ?? {statusCode:200, responseTimeMs:2, responseHeaders:{'content-type':'application/json'}, responseBody:'{"ok":true}'};
    },
    evaluateAssertions,
    validateTargetUrl: (value) => { calls.guard.push(value); return validateTargetUrl(value); },
    UnsafeTargetError,
    withExecutionSlot: async (_userId, fn) => fn(),
    safeFailureCode: (err) => ['TIMEOUT','NETWORK_ERROR','MOCK_NOT_FOUND','MOCK_DISABLED'].includes(err?.code) ? err.code : 'NETWORK_ERROR',
    stateAfterCheck: (m, success) => ({status:success?'UP':'DOWN', consecutiveSuccesses:success?m.consecutiveSuccesses+1:0,
      consecutiveFailures:success?0:m.consecutiveFailures+1}),
    incidentEvent: () => null,
    incidentReason: () => 'rule',
    notificationMessage: () => 'redacted',
  };
  const source = readFileSync(runnerPath, 'utf8');
  // Strip only ESM import/export syntax, to execute the real exported function
  // against narrowly scoped fake dependencies and check the dispatch branch.
  const compiled = source.replace(/^import .*?;\r?\n/gm, '').replace('export async function runClaimedMonitor(', 'async function runClaimedMonitor(');
  assert.notEqual(compiled, source, 'runner must export runClaimedMonitor');
  assert.doesNotMatch(compiled, /\bimport\s+\{/, 'all imports must be isolated by this harness');
  const names = Object.keys(implementations);
  const start = new Function(...names, `${compiled}\nreturn runClaimedMonitor;`)(...Object.values(implementations));
  return {run: () => start(monitor.id), calls};
}

test('BUG-04: owned virtual Mock URL is handled in-process, no DNS/SSRF/network', async () => {
  const {run,calls} = bootRunner();
  const result = await run();
  assert.equal(result.isSuccess, true);
  assert.equal(result.errorMessage, null);
  assert.equal(result.statusCode, 200);
  assert.equal(calls.mock.length, 1);
  assert.equal(calls.mock[0].userId, USER_ID, 'mock engine must receive the actual workspace owner');
  assert.equal(calls.mock[0].target.url, MOCK_URL);
  assert.equal(calls.network.length, 0, 'must not open an outbound socket for a virtual Mock');
  assert.equal(calls.guard.length, 0, 'virtual Mock uses its own strict URL parser');
});

test('BUG-04: mock failure follows normal monitor result processing', async () => {
  const {run,calls} = bootRunner({ mockResult:{ statusCode:503,responseTimeMs:20,responseHeaders:{},responseBody:'{}' } });
  const result = await run();
  assert.equal(result.isSuccess, false);
  assert.equal(result.statusCode, 503);
  assert.equal(calls.mock.length, 1);
  assert.equal(calls.network.length, 0);
});

test('BUG-04: mock dispatch errors fail the check; never fall back to the network', async () => {
  const error = Object.assign(new Error('Mock belongs to another user'), {code:'MOCK_NOT_FOUND'});
  const {run,calls} = bootRunner({mockError:error});
  const result = await run();
  assert.equal(result.isSuccess, false);
  assert.equal(calls.mock.length, 1);
  assert.equal(calls.network.length, 0);
});

test('BUG-04: ordinary public HTTP target retains SSRF validation and timeout', async () => {
  const url = 'https://example.com/health';
  const {run,calls} = bootRunner({url});
  assert.equal((await run()).isSuccess, true);
  assert.deepEqual(calls.guard, [url]);
  assert.equal(calls.network.length, 1);
  assert.equal(calls.network[0].timeoutMs, 5000);
  assert.equal(calls.mock.length, 0);
});

test('BUG-04: forged / invalid virtual host is never treated as a Mock', async () => {
  for (const url of [
    `http://mock.api-monitor.invalid/${MOCK_SERVER_ID}/ping`,
    `https://mock.api-monitor.invalid:443/${MOCK_SERVER_ID}/ping#fragment`,
    `https://mock.api-monitor.invalid/${MOCK_SERVER_ID.slice(0,30)}/ping`,
    'https://127.0.0.1/private',
  ]) {
    const {run,calls} = bootRunner({url});
    assert.equal((await run()).isSuccess, false, url);
    assert.equal(calls.mock.length, 0, url);
    assert.equal(calls.network.length, 0, url);
    assert.equal(calls.guard.length, 1, url);
    assert.equal(calls.check[0].errorMessage, 'UNSAFE_TARGET', url);
  }
});


test('BUG-04b: Mock returns 200 too late => monitor fails with TIMEOUT', async () => {
  const {run,calls} = bootRunner({timeoutMs:1000,
    mockResult:{statusCode:200,responseTimeMs:3000,responseHeaders:{},responseBody:'{}'}});
  const result = await run();
  assert.equal(result.isSuccess,false);
  assert.equal(result.statusCode,null, 'timeout must not preserve successful HTTP status');
  assert.equal(result.errorMessage,'TIMEOUT');
  assert.equal(calls.check.length,1);
  assert.equal(calls.check[0].errorMessage,'TIMEOUT');
  assert.equal(calls.mock.length,1);
  assert.equal(calls.network.length,0);
});

test('BUG-04b: Mock within timeout => expected success', async () => {
  const {run,calls} = bootRunner({timeoutMs:1000,
    mockResult:{statusCode:200,responseTimeMs:999,responseHeaders:{},responseBody:'{}'}});
  const result = await run();
  assert.equal(result.isSuccess,true);
  assert.equal(result.statusCode,200);
  assert.equal(result.errorMessage,null);
  assert.equal(calls.mock.length,1);
});

test('BUG-04b: Mock time exactly at configured boundary is not over budget', async () => {
  const {run} = bootRunner({timeoutMs:1000,
    mockResult:{statusCode:200,responseTimeMs:1000,responseHeaders:{},responseBody:'{}'}});
  const result = await run();
  assert.equal(result.isSuccess,true);
});

test('BUG-04b: public HTTP monitoring remains governed by HTTP client timeout', async () => {
  const {run,calls} = bootRunner({url:'https://example.com/health',timeoutMs:1000,
    manualResponse:{statusCode:200,responseTimeMs:3000,responseHeaders:{},responseBody:'{}'}});
  const result = await run();
  assert.equal(result.isSuccess,true, 'Mock-only guard must not apply to public HTTP');
  assert.equal(calls.network.length,1);
  assert.equal(calls.network[0].timeoutMs,1000);
});
