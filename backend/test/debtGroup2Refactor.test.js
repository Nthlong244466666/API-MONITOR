import test from 'node:test';
import assert from 'node:assert/strict';
import { geminiFetch, geminiErrorCode } from '../src/lib/geminiClient.js';
import { projectOwnerScope, requestOwnerScope, monitorOwnerScope, incidentOwnerScope } from '../src/lib/ownershipScopes.js';

const endpoint='https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
test('DEBT-01: centralized Gemini client permits only the expected HTTPS endpoint', async()=>{
  const previous=globalThis.fetch;
  const seen=[];
  globalThis.fetch=async(url,opts)=>{seen.push({url,opts});return {ok:true,status:200};};
  try {
    const init={method:'POST',headers:{'x-goog-api-key':'secret-key'},body:'{}'};
    const result=await geminiFetch(endpoint,init);
    assert.equal(result.status,200);
    assert.equal(seen.length,1);
    assert.equal(seen[0].url,endpoint);
    assert.equal(seen[0].opts.headers['x-goog-api-key'],'secret-key');
    assert.equal(seen[0].opts.body,'{}');
    assert.equal(seen[0].opts.redirect,'error');
  } finally {globalThis.fetch=previous;}
});
test('DEBT-01: cannot leak Gemini key to user-controlled origin, path or redirect',async()=>{
  const previous=globalThis.fetch;let called=0;globalThis.fetch=async()=>{called++;return {ok:true};};
  try {
    for(const bad of ['http://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      'https://attacker.test/v1beta/models/gemini-2.5-flash:generateContent',
      'https://generativelanguage.googleapis.com.evil.test/v1beta/models/gemini-2.5-flash:generateContent',
      'https://generativelanguage.googleapis.com/redirect',
      endpoint+'?key=abc',
      'https://username:password@generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent']) {
      await assert.rejects(geminiFetch(bad,{method:'POST'}),/Untrusted Gemini endpoint/);
    }
    await assert.rejects(geminiFetch(endpoint,{method:'GET'}),/Untrusted Gemini endpoint/);
    assert.equal(called,0);
  } finally {globalThis.fetch=previous;}
});
test('DEBT-01: Gemini error codes are uniform without leaking upstream payloads',()=>{
  assert.deepEqual([429,401,403,404,500,503].map(geminiErrorCode),[
    'AI_RATE_LIMITED','AI_ACCESS_DENIED','AI_ACCESS_DENIED','AI_MODEL_UNAVAILABLE','AI_PROVIDER_ERROR','AI_PROVIDER_ERROR']);
});
test('DEBT-02: scopes exactly match legacy Prisma relational ownership filters',()=>{
  const user='owner-123';
  const project={workspace:{is:{ownerId:user}}};
  const request={project:{is:project}};
  const monitor={request:{is:request}};
  const incident={monitor:{is:monitor}};
  assert.deepEqual(projectOwnerScope(user),project);
  assert.deepEqual(requestOwnerScope(user),request);
  assert.deepEqual(monitorOwnerScope(user),monitor);
  assert.deepEqual(incidentOwnerScope(user),incident);
});
test('DEBT-02: owner scopes cannot share mutable nested objects between users',()=>{
  const a=requestOwnerScope('user-A'),b=requestOwnerScope('user-B');
  a.project.is.workspace.is.ownerId='changed';
  assert.equal(b.project.is.workspace.is.ownerId,'user-B');
});

test('DEBT-03: Reports validator preserves defaults and strict filters', async()=>{
  const { queryOverview, queryHistory, parseReportInput } = await import('../src/validators/reports.validator.js');
  assert.deepEqual(parseReportInput(queryOverview,{}),{range:30});
  assert.deepEqual(parseReportInput(queryHistory,{range:'7',page:'2'}),{
    range:7,status:'ALL',search:'',page:2,limit:20,
  });
  assert.throws(()=>parseReportInput(queryOverview,{range:'5'}),{code:'INVALID_REPORT_INPUT'});
  assert.throws(()=>parseReportInput(queryOverview,{foo:'bar'}),{code:'INVALID_REPORT_INPUT'});
});

test('DEBT-03: Reports compare and AI body require valid distinct run IDs', async()=>{
  const { queryCompare, bodyAnalysis, parseReportInput } = await import('../src/validators/reports.validator.js');
  const a='00000000-0000-4000-8000-000000000001', b='00000000-0000-4000-8000-000000000002';
  assert.deepEqual(parseReportInput(queryCompare,{left:a,right:b}),{left:a,right:b});
  assert.throws(()=>parseReportInput(queryCompare,{left:a,right:a}),{code:'INVALID_REPORT_INPUT'});
  assert.deepEqual(parseReportInput(bodyAnalysis,{scope:'overview'}),{scope:'overview',range:30});
  assert.throws(()=>parseReportInput(bodyAnalysis,{scope:'run',runId:'not-uuid'}),{code:'INVALID_REPORT_INPUT'});
});
