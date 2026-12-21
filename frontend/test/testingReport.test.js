import test from 'node:test';
import assert from 'node:assert/strict';
import { csvReport } from '../src/services/testingReport.js';

test('CSV protects against formula injection in request names', () => {
  const csv = csvReport({ steps: [{ index: 1, name: '=HYPERLINK("https://example.com")', method: 'GET', status: 'FAILED' }] });
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(!csv.includes('"=HYPERLINK'));
});
test('CSV quotes commas, newlines and double quotes', () => {
  const csv = csvReport({ steps: [{ index: 1, name: 'a,"b"\nc', method: 'GET', status: 'PASSED' }] });
  assert.ok(csv.includes('"a,""b""\nc"'));
});
