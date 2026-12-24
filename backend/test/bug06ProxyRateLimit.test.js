import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { configureTrustedProxy } from '../src/lib/trustedProxy.js';

async function probeServer(trust) {
  const app = express();
  configureTrustedProxy(app, { TRUST_PROXY: trust });
  app.post('/auth/login', rateLimit({ windowMs: 60_000, limit: 2,
    standardHeaders: false, legacyHeaders: false,
    message: { code: 'RATE_LIMITED' } }), (req, res) => res.json({ ip: req.ip }));
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const url = `http://127.0.0.1:${server.address().port}/auth/login`;
  return {
    async hit(forwardedFor) {
      const res = await fetch(url, { method: 'POST', headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : {} });
      const body = await res.json();
      return { status: res.status, body };
    },
    async close() {
      server.closeAllConnections();
      await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    },
  };
}

test('BUG-06: user A exhausts own IP limit; user B not blocked by same localhost proxy', async () => {
  const server = await probeServer('loopback');
  try {
    assert.equal((await server.hit('198.51.100.10')).status, 200);
    assert.equal((await server.hit('198.51.100.10')).status, 200);
    assert.equal((await server.hit('198.51.100.10')).status, 429);
    const different = await server.hit('198.51.100.20');
    assert.equal(different.status, 200);
    assert.equal(different.body.ip, '198.51.100.20');
  } finally { await server.close(); }
});

test('BUG-06: forged leftmost forwarded address cannot evade limit', async () => {
  const server = await probeServer('loopback');
  try {
    await server.hit('198.51.100.10');
    await server.hit('198.51.100.10');
    // Only last untrusted address is used: user-supplied leftmost is ignored.
    assert.equal((await server.hit('203.0.113.99, 198.51.100.10')).status, 429);
  } finally { await server.close(); }
});

test('BUG-06: when proxy is untrusted, forwarded headers are ignored', async () => {
  const server = await probeServer('false');
  try {
    assert.equal((await server.hit('198.51.100.10')).status, 200);
    assert.equal((await server.hit('198.51.100.20')).status, 200);
    assert.equal((await server.hit('198.51.100.30')).status, 429);
  } finally { await server.close(); }
});
