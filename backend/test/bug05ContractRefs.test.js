import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOpenApi, checkContractResponse, compareContracts } from '../src/lib/contractRules.js';

const orderSchema = { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } };
const content = (schema) => ({ content: { 'application/json': { schema } } });
const docFor = (response, components = {}) => ({
  openapi: '3.0.0',
  paths: { '/orders': { get: { responses: { '200': response } } } },
  components,
});
const response = (doc, data) => checkContractResponse(doc, {
  method: 'GET', url: 'https://example.com/orders', statusCode: 200,
  headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
});

test('BUG-05a: response-level $ref validates valid and invalid JSON body', () => {
  const doc = docFor({ $ref: '#/components/responses/Order' }, { responses: { Order: content(orderSchema) } });
  assert.equal(response(doc, { id: 1 }).passed, true);
  const bad = response(doc, { wrong: true });
  assert.equal(bad.passed, false);
  assert.ok(bad.issues.some(i => i.code === 'REQUIRED'));
});

test('BUG-05b: schema-level $ref version comparison catches type change', () => {
  const pointer = content({ $ref: '#/components/schemas/Order' });
  const before = docFor(pointer, { schemas: { Order: orderSchema } });
  const after = docFor(pointer, { schemas: { Order: { type: 'array', items: orderSchema } } });
  const diff = compareContracts(before, after);
  assert.ok(diff.breaking > 0);
  assert.ok(diff.changes.some(i => i.type === 'TYPE_CHANGED'));
});

test('Response references may chain to another internal response', () => {
  const doc = docFor({ $ref: '#/components/responses/First' }, {
    responses: { First: { $ref: '#/components/responses/Second' }, Second: content(orderSchema) },
  });
  assert.equal(response(doc, { id: 2 }).passed, true);
  assert.equal(response(doc, { id: 'not-integer' }).passed, false);
});

test('Malformed, missing, external and cyclic response refs fail closed', () => {
  for (const ref of ['#/components/responses/Missing', 'https://example.com/schema.json', '#/__proto__']) {
    assert.throws(() => normalizeOpenApi(docFor({ $ref: ref })), /[Rr]esponse|\$ref/);
  }
  const cyclic = docFor({ $ref: '#/components/responses/First' }, {
    responses: { First: { $ref: '#/components/responses/Second' }, Second: { $ref: '#/components/responses/First' } },
  });
  assert.throws(() => normalizeOpenApi(cyclic), /\$ref|vòng lặp/);
});

test('Response $ref with unsupported sibling constraints fails closed', () => {
  const doc = docFor({ $ref: '#/components/responses/First', content: {} }, { responses: { First: content(orderSchema) } });
  assert.throws(() => normalizeOpenApi(doc), /\$ref/);
});

test('Nested schema ref changes are caught (child type, property, required and array items)', () => {
  const schema = (idType, more) => ({ type: 'object', properties: {
    nested: { $ref: '#/components/schemas/Child' },
    values: { type: 'array', items: { type: 'string' } },
  } });
  const before = docFor(content({ $ref: '#/components/schemas/Order' }), { schemas: {
    Order: schema(), Child: { type: 'object', properties: { id: { type: 'integer' }, keep: { type: 'string' } } },
  } });
  const after = structuredClone(before);
  after.components.schemas.Child.properties.id.type = 'string';
  delete after.components.schemas.Child.properties.keep;
  after.components.schemas.Child.required = ['id'];
  after.components.schemas.Order.properties.values.items.type = 'integer';
  const diff = compareContracts(before, after);
  assert.ok(diff.breaking >= 4, JSON.stringify(diff));
  for (const type of ['TYPE_CHANGED', 'PROPERTY_REMOVED', 'NEW_REQUIRED_FIELD'])
    assert.ok(diff.changes.some(x => x.type === type));
});

test('Response reference changes inside components are compared', () => {
  const ref = { $ref: '#/components/responses/R' };
  const before = docFor(ref, { responses: { R: content(orderSchema) } });
  const after = docFor(ref, { responses: { R: content({ type: 'array', items: orderSchema }) } });
  assert.ok(compareContracts(before, after).changes.some(c => c.type === 'TYPE_CHANGED'));
});

test('Schema pointer to absent component does not result in zero breaking changes', () => {
  const before = docFor(content({ $ref: '#/components/schemas/Order' }), { schemas: { Order: orderSchema } });
  const after = docFor(content({ $ref: '#/components/schemas/Order' }), { schemas: {} });
  const diff = compareContracts(before, after);
  assert.ok(diff.breaking > 0);
  assert.ok(diff.changes.some(i => i.type === 'REF_UNRESOLVED'));
  assert.equal(response(after, { id: 1 }).passed, false);
});

test('Matching recursive schemas terminate safely in compare', () => {
  const rec = { type: 'object', properties: { child: { $ref: '#/components/schemas/Node' } } };
  const a = docFor(content({ $ref: '#/components/schemas/Node' }), { schemas: { Node: rec } });
  assert.equal(compareContracts(a, structuredClone(a)).breaking, 0);
});

test('Response ref JSON pointer escapes resolve correctly', () => {
  const doc = docFor({ $ref: '#/components/responses/Order~1Data' }, {
    responses: { 'Order/Data': content(orderSchema) },
  });
  assert.equal(response(doc, { id: 1 }).passed, true);
});

test('BUG-05c: header $ref thiếu header bắt buộc hoặc trỏ sai không được PASS', () => {
  const withHeader = (ref) => ({ ...content(orderSchema), headers: { 'X-Id': { $ref: ref } } });
  const components = { headers: { Id: { required: true, schema: { type: 'integer' } } } };
  assert.equal(response(docFor(withHeader('#/components/headers/Id'), components), { id: 1 }).passed, false);
  assert.throws(() => normalizeOpenApi(docFor(withHeader('#/components/headers/Missing'), components)), /Header/);
});

test('BUG-05c: header $ref kiểm tra giá trị kiểu số, kể cả khi nối nhiều tham chiếu', () => {
  const doc = docFor({ ...content(orderSchema), headers: { 'X-Id': { $ref: '#/components/headers/Alias' } } }, {
    headers: { Alias: { $ref: '#/components/headers/Id' }, Id: { required: true, schema: { type: 'integer', minimum: 1 } } },
  });
  const check = (value) => checkContractResponse(doc, {
    method: 'GET', url: 'https://example.com/orders', statusCode: 200,
    headers: { 'content-type': 'application/json', 'X-Id': value }, body: '{"id":1}',
  });
  assert.equal(check('4').passed, true);
  assert.equal(check('0').passed, false);
  assert.equal(check('abc').passed, false);
});

test('BUG-05c: header refs bên ngoài và vòng lặp bị từ chối', () => {
  const make = (ref, headers={}) => docFor({ ...content(orderSchema), headers: { 'X-Id': { $ref: ref } } }, {headers});
  assert.throws(() => normalizeOpenApi(make('https://example.com/header.json')), /Header/);
  assert.throws(() => normalizeOpenApi(make('#/components/headers/A', {
    A: { $ref: '#/components/headers/B' }, B: { $ref: '#/components/headers/A' },
  })), /Header|vòng lặp/);
});
