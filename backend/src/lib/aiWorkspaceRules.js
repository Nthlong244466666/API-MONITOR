// API Monitor v4.3 — pure, data-only validation. Never treat model output as commands.
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const MODES = new Set([
  'requests',
  'assertions',
  'testing',
  'environments',
  'monitors',
  'incidents',
  'reports',
]);
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const PATH = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*){0,15}$/;
const forbidden =
  /\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._~+/-]{12,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/i;
const field = (x, max = 150) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const fail = () => {
  throw new Error('AI_RESPONSE_INVALID');
};
const int = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
export const AI_WORKSPACE_MODES = MODES;
export function redactAiWorkspacePrompt(text) {
  return String(text ?? '')
    .slice(0, 1200)
    .replace(/https?:\/\/[^\s,;]+/gi, '[URL_REDACTED]')
    .replace(
      /\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,})\b/g,
      '[SECRET_REDACTED]',
    )
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]{12,}/gi, 'Bearer [SECRET_REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[TOKEN_REDACTED]')
    .replace(
      /(?:password|passwd|api[_-]?key|client[_-]?secret|authorization|token)\s*[:=]\s*[^\s,;]+/gi,
      '[SENSITIVE_FIELD_REDACTED]',
    )
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL_REDACTED]');
}
function validateConfig(mode, c, meta = {}) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) fail();
  if (mode === 'requests') {
    if (
      !field(c.name, 151) ||
      field(c.name, 151).length < 2 ||
      !METHODS.has(c.method) ||
      typeof c.path !== 'string' ||
      !/^\/(?!\/)[^\r\n#]{0,240}$/.test(c.path) ||
      c.path.includes('://')
    )
      fail();
    const headers = c.headers ?? {};
    if (
      !headers ||
      typeof headers !== 'object' ||
      Array.isArray(headers) ||
      Object.keys(headers).length > 8 ||
      Object.entries(headers).some(
        ([k, v]) => !/^[A-Za-z0-9-]{1,60}$/.test(k) || typeof v !== 'string' || v.length > 250,
      )
    )
      fail();
    const body = c.body ?? null;
    if (body !== null && (typeof body !== 'string' || body.length > 2500)) fail();
    return { name: field(c.name), method: c.method, path: c.path, headers, body };
  }
  if (mode === 'assertions') {
    if (!['STATUS', 'LATENCY', 'JSON'].includes(c.type)) fail();
    if (c.type === 'STATUS') {
      if (c.operator !== 'EQ' || !int(c.expectedValue, 100, 599)) fail();
      return { type: 'STATUS', operator: 'EQ', expectedValue: c.expectedValue, isEnabled: true };
    }
    if (c.type === 'LATENCY') {
      if (!['LT', 'LTE'].includes(c.operator) || !int(c.expectedValue, 1, 120000)) fail();
      return { type: 'LATENCY', operator: c.operator, expectedValue: c.expectedValue, isEnabled: true };
    }
    if (
      typeof c.target !== 'string' ||
      !PATH.test(c.target) ||
      ['__proto__', 'prototype', 'constructor'].some((x) => c.target.split('.').includes(x))
    )
      fail();
    if (c.operator === 'EXISTS')
      return { type: 'JSON', operator: 'EXISTS', target: c.target, isEnabled: true };
    if (
      c.operator !== 'EQ' ||
      !['string', 'number', 'boolean'].includes(typeof c.expectedValue) ||
      (typeof c.expectedValue === 'string' && c.expectedValue.length > 512) ||
      (typeof c.expectedValue === 'number' && !Number.isFinite(c.expectedValue))
    )
      fail();
    return {
      type: 'JSON',
      operator: 'EQ',
      target: c.target,
      expectedValue: c.expectedValue,
      isEnabled: true,
    };
  }
  if (mode === 'testing') {
    if (
      !field(c.name, 121) ||
      field(c.name, 121).length < 2 ||
      !Array.isArray(c.steps) ||
      c.steps.length < 1 ||
      c.steps.length > 30
    )
      fail();
    const seen = new Set();
    const steps = c.steps.map((s) => {
      if (
        !s ||
        !int(s.index, 0, (meta.requestCount ?? 0) - 1) ||
        seen.has(s.index) ||
        !int(s.retryCount ?? 0, 0, 3) ||
        !int(s.delayMs ?? 0, 0, 10000)
      )
        fail();
      seen.add(s.index);
      const method = meta.methods?.[s.index];
      if (!METHODS.has(method)) fail();
      const retryCount = ['GET', 'HEAD', 'OPTIONS'].includes(method) ? (s.retryCount ?? 0) : 0;
      const conditionVariable = field(s.conditionVariable ?? '', 64);
      if (conditionVariable && !NAME.test(conditionVariable)) fail();
      const extractName = field(s.extractName ?? '', 64),
        extractPath = field(s.extractPath ?? '', 256);
      if (
        Boolean(extractName) !== Boolean(extractPath) ||
        (extractName && !NAME.test(extractName)) ||
        (extractPath && !PATH.test(extractPath)) ||
        ['__proto__', 'prototype', 'constructor'].some((x) => extractPath.split('.').includes(x))
      )
        fail();
      return {
        index: s.index,
        retryCount,
        delayMs: s.delayMs ?? 0,
        conditionVariable,
        onFalse: ['SKIP', 'STOP'].includes(s.onFalse) ? s.onFalse : 'SKIP',
        extractName,
        extractPath,
      };
    });
    return { name: field(c.name, 120), stopOnFailure: c.stopOnFailure === true, steps };
  }
  if (mode === 'environments') {
    if (!Array.isArray(c.variables) || !c.variables.length || c.variables.length > 15) fail();
    const names = new Set();
    return {
      variables: c.variables.map((v) => {
        if (!v || typeof v.name !== 'string' || !NAME.test(v.name) || names.has(v.name)) fail();
        names.add(v.name);
        return { name: v.name, isSecret: v.isSecret === true };
      }),
    };
  }
  if (mode === 'monitors') {
    if (
      !int(c.intervalSeconds, 60, 86400) ||
      !int(c.timeoutMs, 1000, 30000) ||
      !int(c.failureThreshold, 1, 20) ||
      !int(c.recoveryThreshold, 1, 20) ||
      c.timeoutMs >= c.intervalSeconds * 1000
    )
      fail();
    return {
      intervalSeconds: c.intervalSeconds,
      timeoutMs: c.timeoutMs,
      failureThreshold: c.failureThreshold,
      recoveryThreshold: c.recoveryThreshold,
    };
  }
  if (mode === 'incidents' || mode === 'reports') {
    const action = field(c.action, 401);
    if (action.length < 8) fail();
    return { action };
  }
  fail();
}
export function normalizeAiWorkspaceProposal(mode, raw, meta = {}) {
  if (
    !MODES.has(mode) ||
    !raw ||
    typeof raw !== 'object' ||
    !Array.isArray(raw.items) ||
    raw.items.length < 1 ||
    raw.items.length > 6
  )
    fail();
  const summary = field(raw.summary, 700);
  if (summary.length < 10 || forbidden.test(summary)) fail();
  const items = raw.items.map((item) => {
    if (!item || typeof item !== 'object') fail();
    const title = field(item.title, 100),
      rationale = field(item.rationale, 350);
    if (
      title.length < 2 ||
      rationale.length < 5 ||
      forbidden.test(title) ||
      forbidden.test(rationale) ||
      typeof item.configJson !== 'string' ||
      item.configJson.length > 8000 ||
      forbidden.test(item.configJson)
    )
      fail();
    let config;
    try {
      config = JSON.parse(item.configJson);
    } catch {
      fail();
    }
    const normalized = validateConfig(mode, config, meta);
    return { title, rationale, config: normalized };
  });
  return { summary, items };
}
export function validateAiWorkspaceConfig(mode, config, meta = {}) {
  return validateConfig(mode, config, meta);
}
export const aiWorkspaceJsonSchema = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          rationale: { type: 'string' },
          configJson: { type: 'string' },
        },
        required: ['title', 'rationale', 'configJson'],
      },
    },
  },
  required: ['summary', 'items'],
};
