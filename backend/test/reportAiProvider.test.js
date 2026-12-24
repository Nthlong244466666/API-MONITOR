import test from 'node:test';
import assert from 'node:assert/strict';
import { requestReportDiagnosis } from '../src/services/reportAiProvider.service.js';

const oldFetch=globalThis.fetch;
const oldKey=process.env.GEMINI_API_KEY;
const oldModel=process.env.GEMINI_MODEL;
const diagnosis={summary:'Trong mẫu có lỗi HTTP 503',confidence:'LOW',possibleCauses:['Dịch vụ có thể không khả dụng'],recommendedActions:['Kiểm tra trạng thái dịch vụ'],evidence:['HTTP 503, 3 lần'],limitations:['Không có log server']};
const context={kind:'api_test_report',summary:{runs:3,failed:1},errors:[{code:'HTTP_5XX',count:1}]};

test('report provider refuses when key is missing',async()=>{
 delete process.env.GEMINI_API_KEY;
 await assert.rejects(requestReportDiagnosis(context),{code:'AI_NOT_CONFIGURED'});
});
test('report provider sends structured Vietnamese report instructions and safe context',async()=>{
 process.env.GEMINI_API_KEY='test-key';process.env.GEMINI_MODEL='gemini-2.5-flash';
 globalThis.fetch=async(url,options)=>{
  assert.match(url,/generativelanguage.googleapis.com/);
  assert.equal(options.headers['x-goog-api-key'],'test-key');
  const body=JSON.parse(options.body);
  assert.match(body.systemInstruction.parts[0].text,/report analyst/);
  assert.match(body.systemInstruction.parts[0].text,/Vietnamese/);
  assert.deepEqual(JSON.parse(body.contents[0].parts[0].text),context);
  assert.equal(JSON.stringify(body).includes('secret-token'),false);
  return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify(diagnosis)}]}}]})};
 };
 const data=await requestReportDiagnosis(context);
 assert.equal(data.model,'gemini-2.5-flash');assert.equal(data.diagnosis.summary,diagnosis.summary);
});
test('report provider handles quota and unavailable upstream safely',async()=>{
 process.env.GEMINI_API_KEY='test-key';process.env.GEMINI_MODEL='gemini-2.5-flash';
 globalThis.fetch=async()=>({ok:false,status:429});
 await assert.rejects(requestReportDiagnosis(context),{code:'AI_RATE_LIMITED'});
 globalThis.fetch=async()=>{throw new Error('sensitive upstream error secret-token');};
 await assert.rejects(requestReportDiagnosis(context),{code:'AI_PROVIDER_UNAVAILABLE'});
});
test('report provider rejects malformed result, never trusts free-form output',async()=>{
 globalThis.fetch=async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{text:'not JSON'}]}}]})});
 await assert.rejects(requestReportDiagnosis(context),{code:'AI_RESPONSE_INVALID'});
});
test.after(()=>{
 globalThis.fetch=oldFetch;
 if(oldKey===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=oldKey;
 if(oldModel===undefined)delete process.env.GEMINI_MODEL;else process.env.GEMINI_MODEL=oldModel;
});
