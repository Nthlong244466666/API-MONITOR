import test from 'node:test';
import assert from 'node:assert/strict';
import { errorHandler } from '../src/middleware/error.middleware.js';
import { HttpError } from '../src/utils/HttpError.js';

function invoke(err, { sent = false } = {}) {
  const result = { status: null, body: null, next: null, logs: [] };
  const request = {
    method: 'GET',
    path: '/api/v1/diagnostics',
    originalUrl: '/api/v1/diagnostics?access_token=SENSITIVE_QUERY_TOKEN',
    query: { access_token: 'SENSITIVE_QUERY_TOKEN' },
  };
  const response = {
    headersSent: sent,
    status(n) { result.status = n; return this; },
    json(data) { result.body = data; return this; },
  };
  const previous = console.error;
  console.error = (...items) => result.logs.push(items.map(String).join(' '));
  try { errorHandler(err, request, response, nextError => { result.next = nextError; }); }
  finally { console.error = previous; }
  return result;
}

test('BUG-07a: intended 502/503 retain status, code and safe message', () => {
  for (const status of [502, 503]) {
    const got = invoke(new HttpError(status, 'SERVICE_UNAVAILABLE', 'Dịch vụ tạm thời không khả dụng.', { secret: 'never-expose' }));
    assert.equal(got.status, status);
    assert.equal(got.body?.success, false);
    assert.equal(got.body?.error?.code, 'SERVICE_UNAVAILABLE');
    assert.equal(got.body?.error?.message, 'Dịch vụ tạm thời không khả dụng.');
    assert.equal('details' in got.body.error, false, 'Server error details must not leak');
    assert.equal(got.logs.length, 1, 'Intended upstream error must be logged once');
    assert.equal(got.logs[0], `[API ERROR] ${status} SERVICE_UNAVAILABLE GET /api/v1/diagnostics`);
    assert.doesNotMatch(got.logs[0], /SENSITIVE_QUERY_TOKEN|access_token|never-expose/);
  }
});

test('BUG-07: client HttpError status and details remain compatible', () => {
  const got = invoke(new HttpError(409, 'ENVIRONMENT_EXISTS', 'Tên môi trường đã tồn tại.', { field: 'name' }));
  assert.equal(got.status, 409);
  assert.deepEqual(got.body.error, {
    code: 'ENVIRONMENT_EXISTS', message: 'Tên môi trường đã tồn tại.', details: { field: 'name' },
  });
});

test('BUG-07: unexpected Error and 500/504 HttpError do not reveal internal details', () => {
  const variants = [new Error('DATABASE_PASSWORD=topsecret'),
    new HttpError(500, 'INTERNAL_DATABASE_ERROR', 'DATABASE_PASSWORD=topsecret'),
    new HttpError(504, 'UPSTREAM_SECRET', 'DATABASE_PASSWORD=topsecret')];
  for (const err of variants) {
    const got = invoke(err);
    assert.equal(got.status, 500);
    assert.deepEqual(got.body, { success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
    assert.doesNotMatch(JSON.stringify(got.body), /topsecret|UPSTREAM_SECRET|INTERNAL_DATABASE_ERROR/);
  }
});

test('BUG-07: invalid JSON and too-large payload mappings stay unchanged', () => {
  for (const [type, expectedStatus, expectedCode] of [
    ['entity.parse.failed', 400, 'INVALID_JSON'],
    ['entity.too.large', 413, 'PAYLOAD_TOO_LARGE'],
  ]) {
    const err = new Error('body contents should not appear'); err.type = type;
    const got = invoke(err);
    assert.equal(got.status, expectedStatus);
    assert.equal(got.body?.error?.code, expectedCode);
  }
});

test('BUG-07: response already sent is delegated to next middleware', () => {
  const err = new Error('after headers');
  const got = invoke(err, { sent: true });
  assert.equal(got.next, err);
  assert.equal(got.status, null);
});
