import test from 'node:test';
import assert from 'node:assert/strict';
import { interpolate, resolveRequest, extractJson } from '../src/services/workflowVariables.js';
test('interpolate URL, headers, body without modifying source', () => {
 const input={url:'{{baseUrl}}/users/{{id}}',headers:{Authorization:'Bearer {{token}}'},body:'{"id":"{{id}}"}'};
 const result=resolveRequest(input,{baseUrl:'https://api.example.org',id:'12',token:'abc'});
 assert.equal(result.url,'https://api.example.org/users/12');assert.equal(result.headers.Authorization,'Bearer abc');assert.equal(result.body,'{"id":"12"}');assert.equal(input.url,'{{baseUrl}}/users/{{id}}');
});
test('missing variables fail safely without leaking identifier/value',()=>assert.throws(()=>interpolate('{{notDefined}}',{}), {code:'VARIABLE_MISSING'}));
test('extract primitive fields, nested and indexed',()=>assert.deepEqual({...extractJson('{"data":{"items":[{"id":19}]},"accessToken":"secret"}',[{name:'id',path:'data.items.0.id'},{name:'token',path:'accessToken'}])},{id:'19',token:'secret'}));
test('reject unsafe paths and nonprimitive results',()=>{
 assert.throws(()=>extractJson('{"data":{"id":1}}',[{name:'x',path:'__proto__.x'}]),{code:'EXTRACTION_RULE_INVALID'});
 assert.throws(()=>extractJson('{"data":{}}',[{name:'x',path:'data.missing'}]),{code:'EXTRACTION_PATH_MISSING'});
 assert.throws(()=>extractJson('{"data":{}}',[{name:'x',path:'data'}]),{code:'EXTRACTION_TYPE_INVALID'});
});
test('no recursive template expansion of variable values',()=>assert.throws(()=>interpolate('{{a}}',{a:'{{secret}}'}),{code:'VARIABLE_UNRESOLVED'}));
test('two-step request chaining with run-scoped values',()=>{
  const values=Object.assign(Object.create(null),{baseUrl:'https://example.org'});
  const token=extractJson('{"accessToken":"abc123","user":{"id":42}}',[{name:'token',path:'accessToken'},{name:'userId',path:'user.id'}]);
  Object.assign(values,token);
  const request=resolveRequest({url:'{{baseUrl}}/users/{{userId}}',headers:{Authorization:'Bearer {{token}}'},body:null},values);
  assert.equal(request.url,'https://example.org/users/42');
  assert.equal(request.headers.Authorization,'Bearer abc123');
});
