import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeSteps, finalRunStatus, safeAssertionResults, compareRuns } from '../src/services/testingRules.js';
test('count step statuses', () => assert.deepEqual(summarizeSteps([{status:'PASSED'},{status:'FAILED'},{status:'SKIPPED'},{status:'CANCELLED'},{status:'RUNNING'}]), {total:5,passed:1,failed:1,skipped:1,canceled:1,completed:4}));
test('final run status', () => {assert.equal(finalRunStatus([{status:'PASSED'}], false),'PASSED');assert.equal(finalRunStatus([{status:'FAILED'}], false),'FAILED');assert.equal(finalRunStatus([{status:'PASSED'}], true),'CANCELLED');});
test('sanitizes assertion output (no actual or expected secrets)', () => {
  assert.deepEqual(safeAssertionResults([{type:'JSON',operator:'EQ',target:'private.apiKey',passed:false,actual:'token',expected:'token'}]),[{type:'JSON',operator:'EQ',target:'[JSON field]',passed:false}]);
});
test('compare runs counts and latency', () => {
 const a={id:'a',status:'FAILED',steps:[{requestId:'1',position:0,status:'PASSED',responseTimeMs:50},{requestId:'2',position:1,status:'FAILED',responseTimeMs:70}]};
 const b={id:'b',status:'PASSED',steps:[{requestId:'1',position:0,status:'PASSED',responseTimeMs:40},{requestId:'2',position:1,status:'PASSED',responseTimeMs:40}]};
 assert.deepEqual(compareRuns(a,b).delta,{passed:1,failed:-1,totalLatencyMs:-40});
});

test('compare reordering and new/removed API without aligning wrong steps', () => {
  const a = { id: 'a', status: 'PASSED', steps: [
    { requestId: 'id1', position: 0, name: 'A', status: 'PASSED', responseTimeMs: 10 },
    { requestId: 'id2', position: 1, name: 'B', status: 'PASSED', responseTimeMs: 20 },
  ] };
  const b = { id: 'b', status: 'FAILED', steps: [
    { requestId: 'id2', position: 0, name: 'B', status: 'FAILED', responseTimeMs: 15 },
    { requestId: 'id3', position: 1, name: 'C', status: 'PASSED', responseTimeMs: 30 },
  ] };
  const result = compareRuns(a, b);
  assert.equal(result.steps.find(s => s.requestId === 'id2').before, 'PASSED');
  assert.equal(result.steps.find(s => s.requestId === 'id2').after, 'FAILED');
  assert.equal(result.steps.find(s => s.requestId === 'id1').after, 'NOT_PRESENT');
  assert.equal(result.steps.find(s => s.requestId === 'id3').before, 'NOT_PRESENT');
});
