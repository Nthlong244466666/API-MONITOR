import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { configureTrustedProxy } from '../src/lib/trustedProxy.js';

function fakeApp() {
  const calls = [];
  return { calls, set(...args) { calls.push(args); } };
}

test('BUG-06: disabled by default, no forwarded header trust', () => {
  const app = fakeApp();
  assert.equal(configureTrustedProxy(app, {}), false);
  assert.deepEqual(app.calls, []);
  assert.equal(configureTrustedProxy(app, { TRUST_PROXY: 'false' }), false);
  assert.deepEqual(app.calls, []);
});

test('BUG-06: explicitly trust only loopback proxy', () => {
  const app = fakeApp();
  assert.equal(configureTrustedProxy(app, { TRUST_PROXY: 'loopback' }), true);
  assert.deepEqual(app.calls, [['trust proxy', 'loopback']]);
});

test('BUG-06: reject dangerous trust proxy=true, hop counts and public networks', () => {
  for (const input of ['true', '1', '2', '0.0.0.0/0', 'uniquelocal', '127.0.0.1,0.0.0.0/0']) {
    const app = fakeApp();
    assert.throws(() => configureTrustedProxy(app, { TRUST_PROXY: input }), /TRUST_PROXY/);
    assert.deepEqual(app.calls, []);
  }
});

test('BUG-06: server app connects the trusted-proxy helper before route mounting', () => {
  const file = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const imported = file.indexOf("import { configureTrustedProxy } from './lib/trustedProxy.js';");
  const activated = file.indexOf('configureTrustedProxy(app);');
  const firstRoute = file.indexOf("app.use('/api/v1/auth'");
  assert.ok(imported >= 0 && activated > imported && firstRoute > activated);
});
