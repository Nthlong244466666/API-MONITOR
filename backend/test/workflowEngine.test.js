import test from 'node:test';
import assert from 'node:assert/strict';
import {executeWorkflowStep, interruptibleWait, WorkflowCancelled} from '../src/services/workflowEngine.js';

test('legacy POST executes exactly once and returns result', async()=>{
  let calls=0;
  const r=await executeWorkflowStep({ method:'POST', policy:null,values:{},execute:async()=>{calls++;return {isSuccess:true,statusCode:201,workflowValues:{token:'private'}};},isCancelled:async()=>false });
  assert.equal(calls,1); assert.equal(r.passed,true); assert.equal(r.attempts.length,1);
  assert.equal(JSON.stringify(r.attempts).includes('private'),false);
});
test('condition false SKIP does not invoke request',async()=>{
  let calls=0;
  const r=await executeWorkflowStep({method:'GET', policy:{condition:{variable:'token',operator:'EXISTS'}},values:{},execute:async()=>{calls++;},isCancelled:async()=>false});
  assert.equal(r.kind,'SKIPPED'); assert.equal(calls,0);
});
test('condition false STOP blocks without sending request',async()=>{
  const r=await executeWorkflowStep({method:'GET',policy:{condition:{variable:'token',operator:'EXISTS',onFalse:'STOP'}},values:{},execute:async()=>{throw Error('called');},isCancelled:async()=>false});
  assert.equal(r.kind,'BLOCKED');
});
test('retry a GET HTTP 503 twice and pass on attempt 3; sanitized timeline',async()=>{
  let calls=0;const sleeps=[];const seen=[];
  const r=await executeWorkflowStep({method:'GET',policy:{retry:{maxRetries:2,baseDelayMs:100,retryOn:['HTTP_5XX']}},values:{},execute:async()=>{calls++;return calls===3?{isSuccess:true,statusCode:200,workflowValues:{secret:'HIDDEN'}}:{isSuccess:false,statusCode:503,responseBody:'sensitive'};},isCancelled:async()=>false,sleep:async t=>sleeps.push(t),onAttempt:async arr=>seen.push(arr)});
  assert.equal(calls,3);assert.equal(r.passed,true);assert.equal(r.attempts.length,3);
  assert.deepEqual(sleeps,[100,200]);assert.equal(seen.length,3);
  assert.equal(JSON.stringify(seen).includes('HIDDEN'),false);
  assert.equal(JSON.stringify(seen).includes('sensitive'),false);
});
test('assertion failure can retry only when requested',async()=>{
  let calls=0;const r=await executeWorkflowStep({method:'GET',policy:{retry:{maxRetries:1,retryOn:['ASSERTION_FAILED'],baseDelayMs:0}},values:{},execute:async()=>{calls++;return {isSuccess:calls===2,statusCode:200}},isCancelled:async()=>false});
  assert.equal(r.passed,true);assert.equal(calls,2);
});
test('unsafe POST with no explicit opt-in cannot retry',async()=>{
  let calls=0;await executeWorkflowStep({method:'POST',policy:{retry:{maxRetries:3,retryOn:['HTTP_5XX']}},values:{},execute:async()=>{calls++;return {isSuccess:false,statusCode:503}},isCancelled:async()=>false});assert.equal(calls,1);
});
test('cancellation interrupts delay before any API call',async()=>{
  let calls=0;let checks=0;
  await assert.rejects(()=>executeWorkflowStep({method:'GET',policy:{delayMs:2000},values:{},execute:async()=>calls++,isCancelled:async()=>++checks>2,sleep:async()=>{}}),WorkflowCancelled);
  assert.equal(calls,0);
});
test('interruptible wait rejects even when 0ms if already canceled',async()=>{
  await assert.rejects(()=>interruptibleWait(0,async()=>true),WorkflowCancelled);
});

test('network exceptions can retry while their raw codes never appear in public logs', async()=>{
  let calls=0;
  const r=await executeWorkflowStep({method:'GET',policy:{retry:{maxRetries:1,retryOn:['NETWORK'],baseDelayMs:0}},values:{},execute:async()=>{if(++calls===1)throw Object.assign(Error('do not log this'),{code:'ECONNRESET'});return {isSuccess:true,statusCode:200};},isCancelled:async()=>false});
  assert.equal(calls,2);assert.equal(r.passed,true);assert.equal(r.attempts[0].errorCode,'EXECUTION_FAILED');
});
