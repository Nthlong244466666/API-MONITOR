import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { analyticsWindow, fillTimeBuckets } from '../src/lib/analyticsRules.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const service = fs.readFileSync(path.join(here, '../src/services/analytics.service.js'), 'utf8');

// Structural protection only; the separate integration suite checks real PostgreSQL semantics.
test('Dashboard SQL uses the compensation on each of the three timestamptz columns', () => {
  for (const column of ['mc.checked_at', 'i.started_at', 'i.resolved_at']) {
    const expected = `extract(epoch from ${column} AT TIME ZONE current_setting('TimeZone'))`;
    assert.equal(service.split(expected).length - 1, 1, `${column} must be compensated exactly once`);
  }
  assert.doesNotMatch(service, /to_timestamp\(floor\(extract\(epoch from (?:mc\.checked_at|i\.started_at|i\.resolved_at)/);
  assert.match(service, /\* \$\{bucketSeconds\} \* 1000\)\s*::float8/);
});

test('Dashboard keeps date filters on both edges for checks and incidents', () => {
  assert.match(service, /mc\.checked_at >= \$\{from\} AND mc\.checked_at <= \$\{to\}/);
  assert.match(service, /i\.started_at >= \$\{from\} AND i\.started_at <= \$\{to\}/);
  assert.match(service, /i\.resolved_at >= \$\{from\} AND i\.resolved_at <= \$\{to\}/);
});

for (const range of ['24h', '7d', '30d']) {
  test(`Dashboard ${range}: epoch-millisecond rows align to the chart grid`, () => {
    const now = new Date('2026-12-25T06:28:00.000Z');
    const window = analyticsWindow(range, now);
    const stepMs = window.bucketSeconds * 1000;
    const eventDate = new Date(now.getTime() - stepMs - 3900);
    const bucket = Math.floor(eventDate.getTime() / stepMs) * stepMs;
    const rows = [{ bucket, totalChecks: 2, passedChecks: 1, averageResponseTimeMs: 35 }];
    const incidents = [{ bucket, openedIncidents: 1, resolvedIncidents: 1 }];
    const points = fillTimeBuckets(window, rows, incidents);
    const target = points.find(item => item.timestamp === new Date(bucket).toISOString());
    assert.ok(target, 'a bucket returned as milliseconds must exist in the chart');
    assert.equal(target.totalChecks, 2);
    assert.equal(target.passedChecks, 1);
    assert.equal(target.successRatePercent, 50);
    assert.equal(target.openedIncidents, 1);
    assert.equal(target.resolvedIncidents, 1);
    assert.equal(points.reduce((sum, p) => sum + p.totalChecks, 0), 2);
  });
}
