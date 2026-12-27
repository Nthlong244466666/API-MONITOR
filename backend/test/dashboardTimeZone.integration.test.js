import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { analyticsWindow } from '../src/lib/analyticsRules.js';

// Opt-in ONLY. Requires a SEPARATE test database with the same migrations as the app.
// All fixture writes happen inside an interactive transaction intentionally rolled back.
const testUrl = process.env.TEST_DATABASE_URL;
const zones = ['UTC', 'Asia/Ho_Chi_Minh'];
const now = new Date('2026-12-25T06:28:00.000Z');
const hour = 3600000;
const day = 24 * hour;

class FixtureRollback extends Error {}

function assertTestDatabase(url, env = process.env) {
  const parsed = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw new Error('TEST_DATABASE_URL must be PostgreSQL');
  const databaseName = decodeURIComponent(parsed.pathname.slice(1));
  if (!/test/i.test(databaseName)) {
    throw new Error('Refusing fixture writes: TEST_DATABASE_URL database name must contain "test".');
  }
  const active = env.DATABASE_URL;
  if (active) {
    const prod = new URL(active);
    const sameDatabase = prod.hostname === parsed.hostname &&
      (prod.port || '5432') === (parsed.port || '5432') &&
      decodeURIComponent(prod.pathname) === decodeURIComponent(parsed.pathname);
    // Only the GitHub Actions job may share its isolated local PostgreSQL service.
    // Still require a database name containing "test" above; local runs fail closed.
    const githubCiTest = env.CI === 'true' &&
      env.GITHUB_ACTIONS === 'true' && env.NODE_ENV === 'test';
    const loopbackService = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
    if (sameDatabase && !(githubCiTest && loopbackService)) {
      throw new Error('TEST_DATABASE_URL must differ from DATABASE_URL outside isolated GitHub Actions CI.');
    }
  }
}

function countsByBucket(times, from, to, stepMs) {
  const counts = new Map();
  for (const date of times) {
    const value = date.getTime();
    if (value < from.getTime() || value > to.getTime()) continue;
    const key = new Date(Math.floor(value / stepMs) * stepMs).toISOString();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Object.fromEntries([...counts].sort((a, b) => a[0].localeCompare(b[0])));
}
function observedByBucket(points, name) {
  return Object.fromEntries(points.filter(p => p[name] > 0)
    .map(p => [p.timestamp, p[name]])
    .sort((a, b) => a[0].localeCompare(b[0])));
}

// Boundaries of all three ranges: just inside, exactly at, just outside.
const offsets = [
  0, hour, 3 * hour, 8 * hour, 20 * hour, 30 * hour, 80 * hour,
  150 * hour, 400 * hour, 700 * hour,
  day - 1, day, day + 1,
  7 * day - 1, 7 * day, 7 * day + 1,
  30 * day - 1, 30 * day, 30 * day + 1,
];
const times = offsets.map(offset => new Date(now.getTime() - offset));
times.push(new Date(now.getTime() + 1)); // future event is outside every time window

const incidentPairs = [
  [new Date(now - 3 * hour), new Date(now - hour)],
  [new Date(now - (7 * day - 1)), new Date(now - (day - 1))],
  [new Date(now - (30 * day - 1)), new Date(now - (7 * day - 1))],
  [new Date(now - (30 * day + 1)), new Date(now - (7 * day + 1))],
];

// These guard checks run even without a database connection.
test('Database safety guard: allow only isolated GitHub Actions CI equality', () => {
  const local = 'postgresql://postgres:ci@localhost:5432/api_monitor_test';
  const ciEnv = { DATABASE_URL: local, CI: 'true', GITHUB_ACTIONS: 'true', NODE_ENV: 'test' };
  assert.doesNotThrow(() => assertTestDatabase(local, ciEnv));
  assert.throws(() => assertTestDatabase(local, { DATABASE_URL: local }), /must differ/);
  assert.throws(() => assertTestDatabase(local, { ...ciEnv, GITHUB_ACTIONS: 'false' }), /must differ/);
  assert.throws(() => assertTestDatabase(local, { ...ciEnv, NODE_ENV: 'development' }), /must differ/);
  assert.throws(() => assertTestDatabase(local, { ...ciEnv, CI: 'false' }), /must differ/);
  const remote = 'postgresql://postgres:ci@db.company.example:5432/api_monitor_test';
  assert.throws(() => assertTestDatabase(remote, { ...ciEnv, DATABASE_URL: remote }), /must differ/);
  const notTest = 'postgresql://postgres:ci@localhost:5432/api_monitor';
  assert.throws(() => assertTestDatabase(notTest, { ...ciEnv, DATABASE_URL: notTest }), /must contain "test"/);
  assert.doesNotThrow(() => assertTestDatabase(local, { DATABASE_URL: 'postgresql://postgres:ci@localhost:5432/api_monitor' }));
});

test('Dashboard uses real PostgreSQL with UTC and Asia/Ho_Chi_Minh; fixture always rolls back',
  { skip: !testUrl && 'Set TEST_DATABASE_URL to a separate migrated test database to enable' },
  async t => {
    assertTestDatabase(testUrl);
    // Set the environment before importing the application's singleton Prisma client.
    process.env.DATABASE_URL = testUrl;
    const { prisma } = await import('../src/lib/prisma.js');
    const { analyticsTrends } = await import('../src/services/analytics.service.js');
    try {
      for (const zone of zones) {
        await t.test(`PostgreSQL TimeZone=${zone}; checks and incidents at range boundaries`, async () => {
          try {
            await prisma.$transaction(async tx => {
              await tx.$executeRawUnsafe(`SET LOCAL TIME ZONE '${zone}'`);
              const tzRows = await tx.$queryRaw`SELECT current_setting('TimeZone') AS tz`;
              assert.equal(tzRows[0].tz, zone, 'requested DB session TimeZone');

              const user = await tx.user.create({
                data: { name: 'Dashboard TZ test', email: `dashboard-tz-${randomUUID()}@example.test`, passwordHash: 'not-a-real-password' },
              });
              const workspace = await tx.workspace.create({ data: { ownerId: user.id, name: 'Dashboard TZ test' } });
              const project = await tx.project.create({ data: { workspaceId: workspace.id, name: 'Dashboard TZ test' } });
              const request = await tx.apiRequest.create({ data: { projectId: project.id, name: 'Dashboard TZ test', url: 'https://example.com' } });
              const monitor = await tx.monitor.create({ data: { requestId: request.id, name: 'Dashboard TZ test' } });
              await tx.monitorCheck.createMany({
                data: times.map((checkedAt, i) => ({
                  monitorId: monitor.id, isSuccess: i % 2 === 0,
                  responseTimeMs: 30 + i, checkedAt,
                })),
              });
              await tx.incident.createMany({
                data: incidentPairs.map(([startedAt, resolvedAt]) => ({
                  monitorId: monitor.id, status: 'RESOLVED', startedAt, resolvedAt,
                })),
              });

              for (const range of ['24h', '7d', '30d']) {
                const result = await analyticsTrends(user.id, range, tx, now);
                const window = analyticsWindow(range, now);
                const stepMs = window.bucketSeconds * 1000;
                const expectedChecks = countsByBucket(times, window.from, window.to, stepMs);
                const expectedOpened = countsByBucket(incidentPairs.map(pair => pair[0]), window.from, window.to, stepMs);
                const expectedResolved = countsByBucket(incidentPairs.map(pair => pair[1]), window.from, window.to, stepMs);
                const label = `${zone} / ${range}`;

                assert.deepEqual(observedByBucket(result.points, 'totalChecks'), expectedChecks, `${label}: check positions and counts`);
                assert.deepEqual(observedByBucket(result.points, 'openedIncidents'), expectedOpened, `${label}: incident opening positions`);
                assert.deepEqual(observedByBucket(result.points, 'resolvedIncidents'), expectedResolved, `${label}: incident closing positions`);
                const expectedTotal = Object.values(expectedChecks).reduce((a, b) => a + b, 0);
                assert.equal(result.points.reduce((a, p) => a + p.totalChecks, 0), expectedTotal, `${label}: no missing checks`);
              }
              // Success is signaled by a deliberate error: transaction ALWAYS rolls back.
              throw new FixtureRollback('Intentional fixture rollback');
            }, { maxWait: 20000, timeout: 60000 });
          } catch (error) {
            if (error instanceof FixtureRollback) return;
            throw error;
          }
        });
      }
    } finally {
      await prisma.$disconnect();
    }
  });
