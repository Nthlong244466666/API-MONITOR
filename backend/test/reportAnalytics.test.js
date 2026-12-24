import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRuns, categorizeFailure, publicRun, publicStep, sanitizedAiContext, localInsights, percentile } from '../src/lib/reportAnalytics.js';

const now=new Date('2026-12-22T11:00:00Z');
const date='2026-12-22T10:00:00Z';
const makeStep=(opts={})=>({id:'s1',position:0,requestId:'r1',name:'GET users',method:'GET',status:'PASSED',httpStatus:200,responseTimeMs:90,attempts:1,retryLog:[],assertions:[],...opts});
const makeRun=(id,status,steps,collectionId='c1')=>({id,collectionId,status,collection:{name:'TEST'},createdAt:date,startedAt:date,finishedAt:'2026-12-22T10:00:02Z',steps});

test('empty reports have no invented pass rate or latency',()=>{
 const r=analyzeRuns([],{range:7,now});
 assert.equal(r.summary.passRate,null);assert.equal(r.summary.p95LatencyMs,null);
 assert.equal(r.trend.length,7);assert.equal(r.sample.analyzed,0);
 assert.equal(localInsights(r)[0].kind,'info');
});
test('pass rate only uses completed PASS and FAIL, excludes CANCELLED',()=>{
 const r=analyzeRuns([makeRun('a','PASSED',[makeStep()]),makeRun('b','FAILED',[makeStep({status:'FAILED',httpStatus:503,attempts:3})]),makeRun('c','CANCELLED',[])],{range:7,now});
 assert.equal(r.summary.runs,3);assert.equal(r.summary.passed,1);assert.equal(r.summary.failed,1);assert.equal(r.summary.cancelled,1);
 assert.equal(r.summary.passRate,50);assert.equal(r.summary.retries,2);assert.equal(r.errors[0].code,'HTTP_5XX');
});
test('flaky needs at least three same-request executions with PASS and FAIL',()=>{
 const r=analyzeRuns([makeRun('a','PASSED',[makeStep()]),makeRun('b','FAILED',[makeStep({status:'FAILED',httpStatus:503})]),makeRun('c','PASSED',[makeStep()])],{range:30,now});
 assert.equal(r.flaky.length,1);assert.equal(r.flaky[0].executions,3);assert.equal(r.flaky[0].failed,1);
});
test('percentiles interpolate and ignore null/invalid values',()=>{
 assert.equal(percentile([20,10,30,null],.5),20);
 assert.equal(percentile([], .95),null);
 assert.equal(percentile([200], .95),200);
});
test('error classification is bounded by known codes and assertions',()=>{
 assert.equal(categorizeFailure(makeStep({status:'FAILED',errorCode:'TIMEOUT'})),'TIMEOUT');
 assert.equal(categorizeFailure(makeStep({status:'FAILED',errorCode:'CONDITION_FALSE'})),'CONDITION');
 assert.equal(categorizeFailure(makeStep({status:'FAILED',httpStatus:200,assertions:[{passed:false}]})),'ASSERTION');
 assert.equal(categorizeFailure(makeStep({status:'PASSED',httpStatus:500})),null);
});
test('AI payload excludes identifiers, descriptions and secrets from free-text fields',()=>{
 const secret='super-private-token-ZZ';
 const runs=[makeRun('a','FAILED',[makeStep({name:'SECRET '+secret,errorCode:'CUSTOM '+secret,requestId:'private-id',status:'FAILED',httpStatus:503,attempts:2,retryLog:[{errorCode:secret,responseBody:secret}],responseBody:secret})])];
 const r=analyzeRuns(runs,{range:7,now});
 const context=sanitizedAiContext(r,'overview');
 const dump=JSON.stringify(context);
 for(const term of ['private-id','SECRET','CUSTOM',secret,'responseBody','headers','token'])assert.equal(dump.includes(term),false,term);
 assert.ok(r.slowest[0].name.includes(secret)); // shown only to owning user, never to provider
 const safe=publicStep(runs[0].steps[0]);
 assert.equal(safe.errorCode,'OTHER');assert.equal(safe.retryLog[0].errorCode,'OTHER');assert.equal(safe.responseBody,undefined);
});
test('trend marks dates with no successful/failed runs as null, not 0%',()=>{
 const r=analyzeRuns([makeRun('a','PASSED',[makeStep()])],{range:7,now});
 assert.equal(r.trend.at(-1).passRate,100);
 assert.equal(r.trend[0].passRate,null);
 assert.equal(r.trend.at(-1).p95LatencyMs,90);
});
test('sample warning is explicit and report history exposes only whitelisted fields',()=>{
 const r=analyzeRuns([makeRun('a','PASSED',[makeStep()])],{range:30,now,totalMatching:100});
 assert.equal(r.sample.truncated,true);
 assert.match(localInsights(r)[0].title,/lấy mẫu/);
 const publicRow=publicRun(makeRun('b','PASSED',[makeStep({body:'secret'})]));
 assert.equal(JSON.stringify(publicRow).includes('secret'),false);
});
