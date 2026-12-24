import test from 'node:test';import assert from 'node:assert/strict';
import {validateSchema,normalizeOpenApi,checkContractResponse,compareContracts} from '../src/lib/contractRules.js';
import {readOpenApiDocument} from '../src/lib/openApiYaml.js';
const document={openapi:'3.1.0',info:{title:'Orders',version:'1.0'},paths:{'/orders/{id}':{get:{responses:{'200':{description:'OK',content:{'application/json':{schema:{type:'object',required:['id','age'],additionalProperties:false,properties:{id:{type:'string'},age:{type:'integer'}}}}}},'404':{description:'Missing'}}}}}};
test('Accept exact JSON Schema',()=>assert.equal(validateSchema({type:'object',required:['id'],properties:{id:{type:'string'}}},{id:'1'}).passed,true));
test('Reject missing required',()=>assert.equal(validateSchema({type:'object',required:['id']},{}).issues[0].code,'REQUIRED'));
test('Reject incorrect integer type',()=>assert.equal(validateSchema({type:'integer'},'20').issues[0].code,'TYPE'));
test('Reject unexpected property',()=>assert.equal(validateSchema({type:'object',additionalProperties:false},{secret:'a'}).issues[0].code,'ADDITIONAL_PROPERTY'));
test('Accept documented OpenAPI path',()=>assert.equal(normalizeOpenApi(document).length,2));
test('Validate matching response',()=>assert.equal(checkContractResponse(document,{method:'GET',url:'https://example.com/orders/123',statusCode:200,headers:{'content-type':'application/json'},body:'{"id":"123","age":20}'}).passed,true));
test('Reject mismatched field in response',()=>assert.equal(checkContractResponse(document,{method:'GET',url:'https://example.com/orders/123',statusCode:200,headers:{'content-type':'application/json'},body:'{"id":"123","age":"20"}'}).issues[0].code,'TYPE'));
test('Reject unexpected status code',()=>assert.equal(checkContractResponse(document,{method:'GET',url:'https://example.com/orders/1',statusCode:503,body:'{}'}).issues[0].code,'STATUS_MISMATCH'));
test('Reject missing endpoint',()=>assert.equal(checkContractResponse(document,{method:'POST',url:'https://example.com/orders/1',statusCode:200,body:'{}'}).issues[0].code,'PATH_MISSING'));
test('Detect removed response',()=>{const b=structuredClone(document);delete b.paths['/orders/{id}'].get.responses['404'];assert.equal(compareContracts(document,b).breaking,1)});
test('Detect new required field',()=>{const b=structuredClone(document);b.paths['/orders/{id}'].get.responses['200'].content['application/json'].schema.required.push('newField');assert.ok(compareContracts(document,b).changes.some(x=>x.type==='NEW_REQUIRED_FIELD'))});
test('Read OpenAPI JSON',()=>assert.equal(readOpenApiDocument(JSON.stringify(document)).openapi,'3.1.0'));
test('Read basic YAML',()=>{const yaml=`openapi: 3.1.0\ninfo:\n  title: Example\n  version: 1.0\npaths:\n  /users:\n    get:\n      responses:\n        '200':\n          description: OK\n          content:\n            application/json:\n              schema:\n                type: array\n                items:\n                  type: object\n                  required:\n                    - id\n                  properties:\n                    id:\n                      type: string\n`;assert.equal(normalizeOpenApi(readOpenApiDocument(yaml,'yaml')).length,1)});
test('YAML rejects prototype injection',()=>assert.throws(()=>readOpenApiDocument('openapi: 3.1.0\n__proto__: BAD','yaml')));
test('YAML rejects invalid indentation',()=>assert.throws(()=>readOpenApiDocument('openapi: 3.1.0\n  broken: yes','yaml')));
test('YAML rejects aliases',()=>assert.throws(()=>readOpenApiDocument('openapi: &anchor','yaml')));
test('Internal refs resolve',()=>{const d={...document,components:{schemas:{Order:{type:'object',required:['id'],properties:{id:{type:'string'}}}}}};d.paths=structuredClone(document.paths);d.paths['/orders/{id}'].get.responses['200'].content['application/json'].schema={$ref:'#/components/schemas/Order'};assert.equal(checkContractResponse(d,{method:'GET',url:'https://example.com/orders/1',statusCode:200,headers:{'content-type':'application/json'},body:'{"id":"a"}'}).passed,true)});
test('Reject cyclical refs',()=>{const d={components:{schemas:{A:{$ref:'#/components/schemas/A'}}}};assert.equal(validateSchema({$ref:'#/components/schemas/A'},123,{document:d}).passed,false)});

// v4.4 audited: prove that unsupported or unexamined content can never silently PASS.
test('Validate every element including position 151',()=>{
 const data=Array.from({length:151},(_,i)=>i===150?'bad':1);
 assert.equal(validateSchema({type:'array',items:{type:'integer'}},data).passed,false);
 assert.equal(validateSchema({type:'array',items:{type:'integer'}},data).issues[0].path,'$[150]');
});
test('Array within bounds can pass; over limit fails explicitly',()=>{
 assert.equal(validateSchema({type:'array',items:{type:'integer'}},Array(151).fill(1)).passed,true);
 assert.equal(validateSchema({type:'array',items:{type:'integer'}},Array(2001).fill(1)).issues[0].code,'ARRAY_LIMIT');
});
test('Reject false positive JSON media values',()=>{
 const d={openapi:'3.1.0',paths:{'/test':{get:{responses:{'200':{content:{'application/json':{schema:{type:'object',required:['ok'],properties:{ok:{type:'boolean'}}}}}}}}}}};
 const response={method:'GET',url:'https://example.com/test',statusCode:200,headers:{'content-type':'application/notjson'},body:'{"ok":true}'};
 assert.equal(checkContractResponse(d,response).issues[0].code,'MEDIA_TYPE');
 assert.equal(checkContractResponse(d,{...response,headers:{'content-type':'application/json; charset=utf-8'}}).passed,true);
});
test('Unsupported media response must not silently PASS',()=>{
 const d={openapi:'3.1.0',paths:{'/test':{get:{responses:{'200':{content:{'text/plain':{schema:{type:'string'}}}}}}}}};
 assert.equal(checkContractResponse(d,{method:'GET',url:'https://example.com/test',statusCode:200,headers:{'content-type':'text/plain'},body:'ok'}).issues[0].code,'UNSUPPORTED_MEDIA');
});
test('Unsupported schema constraints report failure',()=>{
 assert.equal(validateSchema({type:'string',pattern:'^a'},'bbb').issues[0].code,'UNSUPPORTED_KEYWORD');
 assert.equal(validateSchema({allOf:[{type:'string'}]},123).issues[0].code,'UNSUPPORTED_KEYWORD');
 assert.equal(validateSchema({type:'string',format:'custom-unchecked'},'x').issues[0].code,'UNSUPPORTED_FORMAT');
});
test('additionalProperties schema is validated',()=>{
 assert.equal(validateSchema({type:'object',properties:{id:{type:'string'}},additionalProperties:{type:'integer'}},{id:'x',extra:'no'}).issues[0].path,'$.extra');
});
test('Recursive reference with finite child is valid',()=>{
 const d={components:{schemas:{Node:{type:'object',properties:{child:{$ref:'#/components/schemas/Node'}}}}}};
 assert.equal(validateSchema({$ref:'#/components/schemas/Node'},{child:{child:{}}},{document:d}).passed,true);
});
test('Date-time format must contain date and time',()=>{
 assert.equal(validateSchema({type:'string',format:'date-time'},'2026').passed,false);
 assert.equal(validateSchema({type:'string',format:'date-time'},'2026-12-23T12:00:00Z').passed,true);
});
test('Numeric HTTP headers are parsed for validation',()=>{
 const d={openapi:'3.1.0',paths:{'/test':{get:{responses:{'200':{headers:{'x-total':{required:true,schema:{type:'integer',minimum:1}}}}}}}}};
 const r=checkContractResponse(d,{method:'GET',url:'https://example.com/test',statusCode:200,headers:{'x-total':'12'},body:''});
 assert.equal(r.passed,true);
});

test('Malformed schema metadata never silently passes',()=>{
 assert.equal(validateSchema({type:'object',required:'id'},{id:'x'}).issues[0].code,'SCHEMA_INVALID');
 assert.equal(validateSchema({type:'object',properties:'invalid'},{id:1}).issues[0].code,'SCHEMA_INVALID');
 assert.equal(validateSchema({type:'array',items:false},[1]).issues[0].code,'UNSUPPORTED_ITEMS');
 assert.equal(validateSchema({type:'string',enum:'abc'},'zzz').issues[0].code,'SCHEMA_INVALID');
 assert.equal(validateSchema({type:'integer',minimum:'5'},1).issues[0].code,'SCHEMA_INVALID');
});
