// Runtime-only workflow variable resolution. Do not log values or expose them in reports.
const VARIABLE_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]{0,63})\s*\}\}/g;
const PATH_RE = /^[A-Za-z_$][\w$]*(?:\.(?:[A-Za-z_$][\w$]*|\d+))*$/;

export class WorkflowVariableError extends Error {
  constructor(code) {
    super(code);
    this.name = 'WorkflowVariableError';
    this.code = code;
  }
}

export function interpolate(text, values) {
  if (typeof text !== 'string') return text;
  const missing = new Set();
  const result = text.replace(VARIABLE_RE, (_match, name) => {
    if (!Object.hasOwn(values, name) || values[name] === undefined || values[name] === null) {
      missing.add(name);
      return '';
    }
    return String(values[name]);
  });
  if (missing.size) throw new WorkflowVariableError('VARIABLE_MISSING');
  if (/\{\{/.test(result)) throw new WorkflowVariableError('VARIABLE_UNRESOLVED');
  return result;
}

// API_MONITOR_MIN0104_V3: lossless JSON-template interpolation; preserve raw body with no variables.
const JSON_NUMBER_TOKEN = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/;
function jsonCompoundLiteral(raw) {
  // Keep valid object, array and already quoted JSON literal values unchanged.
  // Parse is used for syntax checking ONLY; never serialize its result.
  const first = raw.trimStart()[0];
  if (first !== '{' && first !== '[' && first !== '"') return false;
  try {
    JSON.parse(raw);
    return true;
  } catch {
    return false;
  }
}
function interpolateJsonBody(template, values) {
  // No variables: return exactly as authored. Invalid and empty JSON are valid API test inputs.
  const placeholders = [...template.matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]{0,63})\s*\}\}/g)];
  // A mistyped placeholder such as {{order-id}} must still fail, not be sent literally.
  if (placeholders.length === 0) {
    if (template.includes('{{')) throw new WorkflowVariableError('VARIABLE_UNRESOLVED');
    return template;
  }
  let out = '',
    offset = 0,
    inString = false,
    escaped = false;
  function consume(literal) {
    for (const ch of literal) {
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
    }
  }
  for (const item of placeholders) {
    const before = template.slice(offset, item.index);
    consume(before);
    out += before;
    const name = item[1];
    if (!Object.hasOwn(values, name) || values[name] === undefined || values[name] === null)
      throw new WorkflowVariableError('VARIABLE_MISSING');
    const raw = String(values[name]);
    if (inString) out += JSON.stringify(raw).slice(1, -1);
    else if (
      JSON_NUMBER_TOKEN.test(raw) ||
      raw === 'true' ||
      raw === 'false' ||
      raw === 'null' ||
      jsonCompoundLiteral(raw)
    )
      out += raw; // Preserve long numbers, decimal zeros and huge exponents verbatim.
    else out += JSON.stringify(raw); // Unquoted data is always escaped as a JSON string.
    offset = item.index + item[0].length;
  }
  const tail = template.slice(offset);
  consume(tail);
  out += tail;
  // Catch unmatched template syntax without interpreting braces from variable values.
  if (/\{\{/.test(template.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]{0,63})\s*\}\}/g, '')))
    throw new WorkflowVariableError('VARIABLE_UNRESOLVED');
  return out; // Never parse+reserialize: original JSON number lexemes must survive.
}

export function resolveRequest(target, values) {
  const transform = (value) => {
    if (typeof value === 'string') return interpolate(value, values);
    if (Array.isArray(value)) return value.map(transform);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, val]) => [key, transform(val)]));
    return value;
  };
  const headers = transform(target.headers ?? {});
  const contentType = Object.entries(headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1];
  const jsonBody =
    typeof target.body === 'string' &&
    typeof contentType === 'string' &&
    /^\s*application\/(?:json|[a-z0-9.+-]+\+json)(?:\s*;|\s*$)/i.test(contentType);
  return {
    ...target,
    url: interpolate(target.url, values),
    headers,
    body: jsonBody ? interpolateJsonBody(target.body, values) : transform(target.body ?? null),
  };
}

export function extractJson(body, rules) {
  if (!rules?.length) return {};
  if (typeof body !== 'string' || Buffer.byteLength(body, 'utf8') > 1024 * 1024)
    throw new WorkflowVariableError('EXTRACTION_BODY_INVALID');
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new WorkflowVariableError('EXTRACTION_NOT_JSON');
  }
  const output = Object.create(null);
  for (const rule of rules) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(rule.name) || !PATH_RE.test(rule.path))
      throw new WorkflowVariableError('EXTRACTION_RULE_INVALID');
    const tokens = rule.path.split('.');
    if (tokens.some((t) => ['__proto__', 'constructor', 'prototype'].includes(t)))
      throw new WorkflowVariableError('EXTRACTION_RULE_INVALID');
    let value = parsed;
    for (const part of tokens) {
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, part))
        throw new WorkflowVariableError('EXTRACTION_PATH_MISSING');
      value = value[part];
    }
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean')
      throw new WorkflowVariableError('EXTRACTION_TYPE_INVALID');
    if (String(value).length > 4096) throw new WorkflowVariableError('EXTRACTION_VALUE_TOO_LONG');
    output[rule.name] = String(value);
  }
  return output;
}
