import test from 'node:test';
import assert from 'node:assert/strict';
import {sanitizeMockPrompt,normalizeMockProposal} from '../src/services/mockAiProvider.service.js';
test('prompt redacts URLs, Gemini keys, bearer token and emails',()=>{
 const output=sanitizeMockPrompt('GET https://api.example.com/v1?token=secret contact me@example.com Bearer abcdefghijklmnop and AIza123456789012345678901234567890');
 assert.ok(!output.includes('api.example.com'));
 assert.ok(!output.includes('me@example.com'));
 assert.ok(!output.includes('abcdefghijklmnop'));
 assert.ok(!output.includes('AIza123456789012345678901234567890'));
});
test('AI proposals validated and constrained',()=>{
 const sample={endpoints:[{name:'Get order',method:'GET',pathPattern:'/orders/:id',statusCode:200,responseBody:{id:'{{params.id}}'},explanation:'API đơn hàng'}]};
 assert.deepEqual(normalizeMockProposal(sample).endpoints[0].method,'GET');
 assert.throws(()=>normalizeMockProposal({endpoints:[{...sample.endpoints[0],pathPattern:'http://evil.com'}]}));
 assert.throws(()=>normalizeMockProposal({endpoints:[{...sample.endpoints[0],method:'TRACE'}]}));
 assert.throws(()=>normalizeMockProposal({endpoints:Array(9).fill(sample.endpoints[0])}));
});
