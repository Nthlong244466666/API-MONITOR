// MIN-01..03 audited regression; no database or network required.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readOpenApiDocument } from '../src/lib/openApiYaml.js';
import { resolveRequest } from '../src/services/workflowVariables.js';
import { publicWorkflowError } from '../src/services/workflowEngine.js';
import { publicExecution } from '../src/lib/historyPublicView.js';
import { categorizeFailure, publicCode } from '../src/lib/reportAnalytics.js';

// Audit baseline, plus regressions for quote injection/prototype pollution.
test('MIN-01: YAML bare HTTP status 200:', () => {
  const x=readOpenApiDocument('openapi: 3.0.0\npaths:\n  /a:\n    get:\n      responses:\n        200:\n          description: ok\n','yaml');
  assert.ok(Object.hasOwn(x.paths['/a'].get.responses, '200'));
});
test('MIN-01: YAML flow sequence [id, name]', () => {
  const x=readOpenApiDocument('required: [id, name]\n','yaml');
  assert.deepEqual(x.required,['id','name']);
});
test('MIN-01: YAML indentless list', () => {
  const x=readOpenApiDocument('openapi: 3.0.0\ntags:\n- name: orders\npaths: {}\n','yaml');
  assert.equal(x.tags[0].name,'orders');
});
test('MIN-01: reject aliases, bad keys, and nested flow injection', () => {
  for(const x of ['data: *anchor','data: &a','__proto__: changed','headers: {"constructor":"bad"}','tags: [*alias]'])
    assert.throws(()=>readOpenApiDocument(x,'yaml'), {name:'Error'});
  assert.equal({}.changed,undefined);
});
test('MIN-01: reject duplicate keys',()=>{
  assert.throws(()=>readOpenApiDocument('responses:\n  200: yes\n  200: no\n','yaml'),/trùng key/);
});
test('MIN-02: quotation and newline in JSON-string placeholders', () => {
  const r=resolveRequest({url:'https://example.com',headers:{'content-type':'application/json'},body:'{"name":"{{name}}"}'},{name:'A "B"\nC\\D'});
  assert.deepEqual(JSON.parse(r.body),{name:'A "B"\nC\\D'});
});
test('MIN-02: unquoted variable is escaped and JSON-safe', () => {
  const r=resolveRequest({url:'https://example.com',headers:{'content-type':'application/json'},body:'{"name":{{name}},"count":{{count}},"active":{{active}}}'},{name:'X", "admin":true',count:'3',active:'true'});
  assert.deepEqual(JSON.parse(r.body),{name:'X", "admin":true',count:3,active:true});
});
test('MIN-02: interpolate non-JSON bodies without changing legacy behavior', () => {
  const r=resolveRequest({url:'https://example.com',headers:{'content-type':'text/plain'},body:'hello {{name}}'},{name:'World'});
  assert.equal(r.body,'hello World');
});
test('MIN-02: nested curly braces in literal value are not unresolved syntax', () => {
  const r=resolveRequest({url:'https://example.com',headers:{'content-type':'application/problem+json'},body:'{"name":"{{name}}"}'},{name:'x{{literal}}y'});
  assert.equal(JSON.parse(r.body).name,'x{{literal}}y');
});
test('MIN-02: missing variables must fail closed', () => {
  assert.throws(()=>resolveRequest({url:'https://example.com',headers:{'content-type':'application/json'},body:'{"x":"{{missing}}"}'},{}),{code:'VARIABLE_MISSING'});
});
test('MIN-03: contract codes are preserved in workflow and execution history', () => {
  for(const code of ['CONTRACT_VIOLATION','CONTRACT_VALIDATION_ERROR']) {
    assert.equal(publicWorkflowError(code),code);
    assert.equal(publicExecution({id:'x',errorMessage:code}).errorMessage,code);
  }
  assert.equal(publicExecution({id:'x',errorMessage:'SECRET_TOKEN_CONTENT'}).errorMessage,'EXECUTION_ERROR');
  assert.equal(publicWorkflowError('raw token here'),'EXECUTION_FAILED');
});
test('MIN-03: failed condition maps to CONDITION report group', () => {
  assert.equal(categorizeFailure({status:'FAILED',errorCode:'CONDITION_NOT_MET'}),'CONDITION');
  assert.equal(publicCode('CONDITION_NOT_MET'),'CONDITION_NOT_MET');
  assert.equal(publicCode('SECRET_TOKEN_CONTENT'),'OTHER');
});

test('MIN-02: preserve numeric lexemes byte-for-byte (long ID, decimals, exponent)', () => {
  const body='{"id": {{id}}, "decimal": {{decimal}}, "huge": {{huge}}}';
  const out=resolveRequest({url:'https://example.com',headers:{'Content-Type':'application/json'},body},{id:'12345678901234567890',decimal:'1.10',huge:'1e999'}).body;
  assert.equal(out,'{"id": 12345678901234567890, "decimal": 1.10, "huge": 1e999}');
  assert.ok(!out.includes('12345678901234567000'));
});
test('MIN-02: pass invalid and empty JSON body unchanged when there are no placeholders', () => {
  for(const body of ['', '{invalid:', '{"id":1,}', 'null', '  {"id": 1.10}  ']) {
    const result=resolveRequest({url:'https://example.com',headers:{'content-type':'application/json'},body},{});
    assert.equal(result.body, body);
  }
});
test('MIN-02: mistyped placeholder is rejected instead of being sent literally', () => {
  for(const body of ['{"id":"{{order-id}}"}', '{"a": "{{ malformed"}'])
    assert.throws(()=>resolveRequest({url:'https://example.com',headers:{'content-type':'application/json'},body},{}),{code:'VARIABLE_UNRESOLVED'});
});
test('MIN-02: unquoted string never injects fields, and unusual numbers remain strings', () => {
  const dangerous='X", "admin":true';
  const result=resolveRequest({url:'https://example.com',headers:{'content-type':'application/json'},body:'{"name": {{name}}, "other": {{other}}}'},{name:dangerous,other:'Infinity'});
  assert.deepEqual(JSON.parse(result.body),{name:dangerous,other:'Infinity'});
});
test('MIN-02: intentionally invalid JSON with variable remains intentionally invalid', () => {
  const result=resolveRequest({url:'https://example.com',headers:{'content-type':'application/json'},body:'{"age": {{age}},'},{age:'27'});
  assert.equal(result.body,'{"age": 27,');
});

test('MIN-02: valid JSON array/object/quoted literals keep raw number spelling', () => {
  const body='{"arr": {{arr}}, "literal": {{literal}}}';
  const out=resolveRequest({url:'https://example.com',headers:{'content-type':'application/json'},body},{arr:'[1.10,12345678901234567890]',literal:'"quoted"'}).body;
  assert.equal(out,'{"arr": [1.10,12345678901234567890], "literal": "quoted"}');
});
