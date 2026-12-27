import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

export const SOCIAL_PROVIDERS = ['google', 'github'];
export const SOCIAL_COOKIE_NAME = 'api_monitor_oauth_state';
export const OAUTH_TTL_MS = 10 * 60 * 1000;
export const socialHash = (value) => createHash('sha256').update(value).digest('hex');
export const randomSecret = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const pkceChallenge = (verifier) => createHash('sha256').update(verifier).digest('base64url');
export function equalSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
export function validProvider(p) {
  return SOCIAL_PROVIDERS.includes(p);
}
export function socialProviderConfig(provider, env = process.env) {
  const vars = {
    google: ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'],
    github: ['GITHUB_OAUTH_CLIENT_ID', 'GITHUB_OAUTH_CLIENT_SECRET'],
  }[provider];
  if (!vars) return null;
  const id = env[vars[0]]?.trim();
  const secret = env[vars[1]]?.trim();
  return id && secret ? { id, secret } : null;
}
export function publicOrigin(env = process.env) {
  const value = env.SOCIAL_PUBLIC_ORIGIN?.trim() || env.APP_ORIGINS?.split(',')[0]?.trim();
  if (!value) throw new Error('SOCIAL_PUBLIC_ORIGIN or APP_ORIGINS required');
  const url = new URL(value);
  if (url.origin !== value.replace(/\/$/, '') || !['http:', 'https:'].includes(url.protocol))
    throw new Error('Invalid social public origin');
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))
    throw new Error('Social callback origin requires HTTPS');
  return url.origin;
}
export function safeDisplayName(name, provider) {
  return (typeof name === 'string' ? name.trim().slice(0, 100) : '') || `${provider} user`;
}
export function socialEmail(identity) {
  if (identity.verifiedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity.verifiedEmail))
    return identity.verifiedEmail.toLowerCase();
  return `${identity.provider}-${identity.subject}@login.api-monitor.invalid`;
}
export function safeOAuthError(code) {
  const allowed = [
    'OAUTH_DENIED',
    'OAUTH_EXPIRED',
    'OAUTH_INVALID',
    'OAUTH_PROVIDER_ERROR',
    'ACCOUNT_LINK_REQUIRED',
    'ACCOUNT_ALREADY_LINKED',
    'OAUTH_NOT_CONFIGURED',
  ];
  return allowed.includes(code) ? code : 'OAUTH_FAILED';
}
