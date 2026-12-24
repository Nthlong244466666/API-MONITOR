import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeWorkflowPolicy, validateWorkflowMethod, checkWorkflowCondition,
  shouldRetryWorkflow, retryDelayMs, shouldStopOnStepFailure, failureCategory,
} from '../src/services/workflowPolicy.js';

test('legacy step defaults to sequential no-retry and inherits stopOnFailure', () => {
  const p = normalizeWorkflowPolicy(null);
  assert.equal(p.condition, null);
  assert.equal(p.retry.maxRetries, 0);
  assert.equal(p.delayMs, 0);
  assert.equal(shouldStopOnStepFailure(true, p), true);
  assert.equal(shouldStopOnStepFailure(false, p), false);
});
test('EXISTS and NOT_EXISTS distinguish missing from zero and empty', () => {
  const env = Object.assign(Object.create(null), { token: '', count: 0 });
  assert.equal(checkWorkflowCondition({variable:'token',operator:'EXISTS'},env),true);
  assert.equal(checkWorkflowCondition({variable:'count',operator:'EXISTS'},env),true);
  assert.equal(checkWorkflowCondition({variable:'unknown',operator:'NOT_EXISTS'},env),true);
  assert.equal(checkWorkflowCondition({variable:'token',operator:'NOT_EXISTS'},env),false);
});
test('comparisons numeric and exact string, invalid numeric is false', () => {
  const env = { num: '10', word: 'Ready' };
  assert.equal(checkWorkflowCondition({variable:'num',operator:'GT',value:'9'},env),true);
  assert.equal(checkWorkflowCondition({variable:'num',operator:'LTE',value:'10'},env),true);
  assert.equal(checkWorkflowCondition({variable:'word',operator:'EQ',value:'ready'},env),false);
  assert.equal(checkWorkflowCondition({variable:'word',operator:'LT',value:'2'},env),false);
});
test('reject out-of-range policy', () => {
  assert.throws(()=>normalizeWorkflowPolicy({delayMs:10001}));
  assert.throws(()=>normalizeWorkflowPolicy({retry:{maxRetries:4}}));
  assert.throws(()=>normalizeWorkflowPolicy({condition:{variable:'bad space',operator:'EXISTS'}}));
  assert.throws(()=>normalizeWorkflowPolicy({retry:{retryOn:['HTTP_5XX','HTTP_5XX']}}));
});
test('retry only matching categories and explicit unsafe opt-in', () => {
  const p={retry:{maxRetries:2,retryOn:['TIMEOUT','HTTP_5XX'],baseDelayMs:400}};
  assert.equal(shouldRetryWorkflow({method:'GET',policy:p,attempt:1,errorCode:'REQUEST_TIMEOUT',passed:false}),true);
  assert.equal(shouldRetryWorkflow({method:'GET',policy:p,attempt:3,errorCode:'REQUEST_TIMEOUT',passed:false}),false);
  assert.equal(shouldRetryWorkflow({method:'GET',policy:p,attempt:1,httpStatus:404,passed:false}),false);
  assert.equal(shouldRetryWorkflow({method:'POST',policy:p,attempt:1,httpStatus:503,passed:false}),false);
  assert.throws(()=>validateWorkflowMethod('DELETE',p));
  assert.doesNotThrow(()=>validateWorkflowMethod('POST',{retry:{maxRetries:2,allowUnsafe:true}}));
  assert.equal(failureCategory(null,503,false),'HTTP_5XX');
  assert.equal(retryDelayMs(p,2),800);
});
test('failure continuation per step overrides Collection switch',()=>{
  assert.equal(shouldStopOnStepFailure(true,{onFailure:'CONTINUE'}),false);
  assert.equal(shouldStopOnStepFailure(false,{onFailure:'STOP'}),true);
});
