import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { patchSchemaWithoutDefaults } from '../src/lib/patchSchema.js';

const schema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).default(''),
  stopOnFailure: z.boolean().default(false),
  dataRows: z.array(z.record(z.string(), z.string())).default([]),
  delayMs: z.number().int().min(0).default(0),
  responseBody: z.unknown().default({}),
  workflowPolicy: z.object({ delayMs: z.number().int().default(0) }).default({}),
}).strict();
const patch = patchSchemaWithoutDefaults(schema);

test('BUG-03: PATCH name must not manufacture omitted fields', () => {
  assert.deepEqual(patch.parse({ name: 'After' }), { name: 'After' });
});

test('BUG-03: POST defaults still behave as before', () => {
  const created = schema.parse({ name: 'Before' });
  assert.equal(created.description, '');
  assert.equal(created.stopOnFailure, false);
  assert.deepEqual(created.dataRows, []);
  assert.deepEqual(created.responseBody, {});
});

test('BUG-03: PATCH can explicitly clear a string, array, delay and body', () => {
  assert.deepEqual(patch.parse({ description: '', dataRows: [], delayMs: 0, responseBody: {} }),
    { description: '', dataRows: [], delayMs: 0, responseBody: {} });
});

test('BUG-03: PATCH can explicitly switch boolean to false', () => {
  assert.deepEqual(patch.parse({ stopOnFailure: false }), { stopOnFailure: false });
});

test('BUG-03: PATCH nested object keeps its own defaults when provided', () => {
  assert.deepEqual(patch.parse({ workflowPolicy: {} }), { workflowPolicy: { delayMs: 0 } });
  assert.deepEqual(patch.parse({ name: 'Other' }), { name: 'Other' });
});

test('BUG-03: empty PATCH is rejected', () => {
  assert.equal(patch.safeParse({}).success, false);
});

test('BUG-03: unknown key is rejected', () => {
  assert.equal(patch.safeParse({ debug: true }).success, false);
});

test('BUG-03: invalid name fails validation, valid trim is retained', () => {
  assert.equal(patch.safeParse({ name: 'a' }).success, false);
  assert.deepEqual(patch.parse({ name: '  valid  ' }), { name: 'valid' });
});

test('BUG-03: field-level optionality does not accept null unless originally allowed', () => {
  assert.equal(patch.safeParse({ stopOnFailure: null }).success, false);
});

test('BUG-03: external defaults are removed after omit() (Contract PATCH)', () => {
  const contract = z.object({ name: z.string(), source: z.string(), format: z.enum(['auto','json','yaml']).default('auto') }).strict();
  assert.deepEqual(patchSchemaWithoutDefaults(contract.omit({ source: true })).parse({ name: 'v2' }), { name: 'v2' });
});
