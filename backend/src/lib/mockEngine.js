// API Monitor v4.2 - deterministic, in-process mock engine. No eval, networking or arbitrary JavaScript.
import { randomUUID } from 'node:crypto';

export const MOCK_HOST = 'mock.api-monitor.invalid';
export const MAX_MOCK_RESPONSE_BYTES = 256_000;
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const PATH_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}(?:\.[A-Za-z_][A-Za-z0-9_]{0,63}){0,4}$/;

export function parseMockUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.hostname.toLowerCase() !== MOCK_HOST) return null;
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return null;
  const match = url.pathname.match(
    /^\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})(\/.*)?$/i,
  );
  if (!match) return null;
  return { serverId: match[1].toLowerCase(), path: match[2] || '/', query: url.searchParams };
}

export function mockUrl(serverId, path = '/') {
  if (!/^[0-9a-f-]{36}$/i.test(serverId) || !validatePathPattern(path))
    throw new TypeError('Invalid mock address');
  // Mock URLs are virtual addresses dispatched inside API Monitor; never send them to DNS.
  return `https://${MOCK_HOST}/${serverId}${path}`;
}

export function validatePathPattern(pattern) {
  return (
    typeof pattern === 'string' &&
    pattern.length <= 160 &&
    pattern.startsWith('/') &&
    !pattern.includes('?') &&
    !pattern.includes('#') &&
    !pattern.includes('//') &&
    !pattern.includes('..') &&
    /^\/(?:[A-Za-z0-9_.~-]+|:[A-Za-z_][A-Za-z0-9_]{0,63})?(?:\/(?:[A-Za-z0-9_.~-]+|:[A-Za-z_][A-Za-z0-9_]{0,63}))*\/?$/.test(
      pattern,
    )
  );
}

export function matchPath(pattern, actual) {
  if (
    !validatePathPattern(pattern) ||
    typeof actual !== 'string' ||
    actual.length > 1000 ||
    /[\0\r\n]/.test(actual)
  )
    return null;
  const template = pattern.split('/').filter(Boolean);
  const segments = actual.split('/').filter(Boolean);
  if (template.length !== segments.length) return null;
  const params = Object.create(null);
  for (let i = 0; i < template.length; i++) {
    const part = template[i];
    let found;
    try {
      found = decodeURIComponent(segments[i]);
    } catch {
      return null;
    }
    if (found.includes('/') || found === '.' || found === '..' || found.length > 200) return null;
    if (part.startsWith(':')) params[part.slice(1)] = found;
    else if (part !== found) return null;
  }
  return params;
}

function lookupPath(obj, path) {
  if (!PATH_KEY.test(path)) return undefined;
  let found = obj;
  for (const key of path.split('.')) {
    if (FORBIDDEN_KEYS.has(key) || found == null || typeof found !== 'object' || !Object.hasOwn(found, key))
      return undefined;
    found = found[key];
  }
  return found;
}
export function normalizeRequest(input) {
  const method = String(input.method || 'GET').toUpperCase();
  if (!HTTP_METHODS.includes(method)) throw new TypeError('Unsupported HTTP method');
  const headers = Object.create(null);
  for (const [key, value] of Object.entries(input.headers ?? {})) {
    if (/^[a-z0-9-]{1,80}$/i.test(key) && typeof value === 'string') headers[key.toLowerCase()] = value;
  }
  let body;
  if (typeof input.body === 'string' && input.body.trim() && Buffer.byteLength(input.body) <= 100_000) {
    try {
      body = JSON.parse(input.body);
    } catch {
      body = undefined;
    }
  } else if (input.body && typeof input.body === 'object') body = input.body;
  return { method, headers, body };
}
export function matchesRules(rules, request, params, query) {
  if (!Array.isArray(rules) || rules.length > 8) return false;
  for (const rule of rules) {
    if (
      !rule ||
      !['QUERY', 'HEADER', 'BODY', 'PATH'].includes(rule.source) ||
      !['EQ', 'NEQ', 'EXISTS', 'CONTAINS'].includes(rule.operator)
    )
      return false;
    if (
      (rule.source === 'HEADER' ? !/^[A-Za-z0-9-]{1,80}$/.test(rule.key) : !PATH_KEY.test(rule.key)) ||
      rule.key.split('.').some((k) => FORBIDDEN_KEYS.has(k))
    )
      return false;
    let value;
    if (rule.source === 'QUERY') value = query.get(rule.key) ?? undefined;
    else if (rule.source === 'HEADER') value = request.headers[rule.key.toLowerCase()];
    else if (rule.source === 'PATH') value = params[rule.key];
    else value = lookupPath(request.body, rule.key);
    const actual = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
    const expected = String(rule.value ?? '');
    if (rule.operator === 'EXISTS' && value === undefined) return false;
    if (rule.operator === 'EQ' && (value === undefined || actual !== expected)) return false;
    if (rule.operator === 'NEQ' && (value === undefined || actual === expected)) return false;
    if (rule.operator === 'CONTAINS' && (value === undefined || !actual.includes(expected))) return false;
  }
  return true;
}

export function chooseEndpoint(endpoints, { method, path, query, headers, body, scenarioState }) {
  const request = normalizeRequest({ method, headers, body });
  // Caller must order endpoints by priority descending, then createdAt ascending.
  for (const endpoint of endpoints) {
    if (endpoint.method !== request.method) continue;
    if (endpoint.requireState && endpoint.requireState !== scenarioState) continue;
    const params = matchPath(endpoint.pathPattern, path);
    if (!params) continue;
    if (!matchesRules(endpoint.matchRules ?? [], request, params, query)) continue;
    return { endpoint, params, request };
  }
  return null;
}

function tokenValue(token, ctx) {
  if (token === 'uuid') return ctx.uuid;
  if (token === 'now') return ctx.now;
  if (token === 'epochMs') return ctx.epochMs;
  if (token === 'state') return ctx.state;
  const [scope, ...rest] = token.split('.');
  if (!rest.length || rest.some((k) => FORBIDDEN_KEYS.has(k))) return undefined;
  const key = rest.join('.');
  if (scope === 'params') return lookupPath(ctx.params, key);
  if (scope === 'query') return ctx.query.get(key) ?? undefined;
  if (scope === 'body') return lookupPath(ctx.body, key);
  return undefined;
}
export function renderTemplate(template, context, uuid = randomUUID) {
  const ctx = { ...context, uuid: uuid(), now: new Date().toISOString(), epochMs: Date.now() };
  const expand = (value, depth = 0) => {
    if (depth > 16) throw new TypeError('Mock template too deeply nested');
    if (typeof value === 'string') {
      const full = value.match(/^\{\{\s*([A-Za-z_][\w.]*)\s*\}\}$/);
      if (full) {
        const item = tokenValue(full[1], ctx);
        return item === undefined ? null : item;
      }
      return value.replace(/\{\{\s*([A-Za-z_][\w.]*)\s*\}\}/g, (_m, token) => {
        const found = tokenValue(token, ctx);
        return found == null ? '' : typeof found === 'object' ? JSON.stringify(found) : String(found);
      });
    }
    if (Array.isArray(value)) return value.map((x) => expand(x, depth + 1));
    if (value && typeof value === 'object') {
      const result = Object.create(null);
      for (const [key, val] of Object.entries(value))
        if (!FORBIDDEN_KEYS.has(key)) result[key] = expand(val, depth + 1);
      return result;
    }
    return value;
  };
  const rendered = expand(template);
  if (Buffer.byteLength(JSON.stringify(rendered), 'utf8') > MAX_MOCK_RESPONSE_BYTES)
    throw Object.assign(new Error('Mock response too large'), { code: 'RESPONSE_TOO_LARGE' });
  return rendered;
}

export function generatedSamplePath(pattern) {
  return validatePathPattern(pattern) ? pattern.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '1') : '/';
}
