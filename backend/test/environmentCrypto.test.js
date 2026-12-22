import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { encryptVariable, decryptVariable, encryptionReady } from '../src/services/environmentCrypto.js';

test('environment values use authenticated encryption', () => {
  const before = process.env.ENVIRONMENT_ENCRYPTION_KEY;
  try {
    process.env.ENVIRONMENT_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    assert.equal(encryptionReady(), true);
    const secret = 'Bearer test-123-✓';
    const encrypted = encryptVariable(secret);
    assert.notEqual(encrypted, secret);
    assert.equal(decryptVariable(encrypted), secret);
    assert.notEqual(encryptVariable(secret), encrypted);
    assert.throws(() => decryptVariable(encrypted.slice(0, -4) + 'xxxx'));
  } finally {
    if (before === undefined) delete process.env.ENVIRONMENT_ENCRYPTION_KEY;
    else process.env.ENVIRONMENT_ENCRYPTION_KEY = before;
  }
});
test('invalid key fails closed', () => {
  const before = process.env.ENVIRONMENT_ENCRYPTION_KEY;
  try {
    process.env.ENVIRONMENT_ENCRYPTION_KEY = 'not-a-key';
    assert.equal(encryptionReady(), false);
    assert.throws(() => encryptVariable('anything'), { code: 'ENV_KEY_MISSING' });
  } finally {
    if (before === undefined) delete process.env.ENVIRONMENT_ENCRYPTION_KEY;
    else process.env.ENVIRONMENT_ENCRYPTION_KEY = before;
  }
});
