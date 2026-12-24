// BUG-06: Trust only same-host reverse proxies. Never trust arbitrary public
// X-Forwarded-* headers or a configurable unbounded hop count.
// The server listens on 127.0.0.1; Vite dev proxy connects from loopback.
export function configureTrustedProxy(app, env = process.env) {
  const raw = env.TRUST_PROXY;
  if (raw === undefined || raw === null) return false;
  if (typeof raw !== 'string') throw new Error('TRUST_PROXY must be a string');
  const value = raw.trim();
  if (!value || value === 'false') return false;
  if (value !== 'loopback') {
    throw new Error('Unsupported TRUST_PROXY value. Use loopback only for a local reverse proxy.');
  }
  app.set('trust proxy', 'loopback');
  return true;
}
