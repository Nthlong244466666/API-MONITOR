// v4.1-C: pure, side-effect-free workflow policies. No arbitrary JavaScript execution.
export const DEFAULT_WORKFLOW_POLICY = Object.freeze({
  condition: null,
  delayMs: 0,
  retry: Object.freeze({
    maxRetries: 0,
    baseDelayMs: 400,
    retryOn: ['TIMEOUT', 'NETWORK', 'HTTP_5XX', 'HTTP_429'],
    allowUnsafe: false,
  }),
  onFailure: 'INHERIT',
});

const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const CONDITION_OPERATORS = new Set(['EXISTS', 'NOT_EXISTS', 'EQ', 'NEQ', 'LT', 'LTE', 'GT', 'GTE']);
const RETRY_CATEGORIES = new Set(['TIMEOUT', 'NETWORK', 'HTTP_5XX', 'HTTP_429', 'ASSERTION_FAILED']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function normalizeWorkflowPolicy(raw) {
  if (raw == null)
    return {
      condition: null,
      delayMs: 0,
      retry: {
        maxRetries: 0,
        baseDelayMs: 400,
        retryOn: [...DEFAULT_WORKFLOW_POLICY.retry.retryOn],
        allowUnsafe: false,
      },
      onFailure: 'INHERIT',
    };
  if (typeof raw !== 'object' || Array.isArray(raw)) throw Error('WORKFLOW_POLICY_INVALID');
  const condition = raw.condition ?? null;
  const retry = raw.retry ?? {};
  if (!retry || typeof retry !== 'object' || Array.isArray(retry)) throw Error('WORKFLOW_RETRY_INVALID');
  const policy = {
    condition: condition
      ? {
          variable: condition.variable,
          operator: condition.operator,
          value: condition.value ?? '',
          onFalse: condition.onFalse ?? 'SKIP',
        }
      : null,
    delayMs: raw.delayMs ?? 0,
    retry: {
      maxRetries: retry.maxRetries ?? 0,
      baseDelayMs: retry.baseDelayMs ?? 400,
      retryOn: retry.retryOn ?? [...DEFAULT_WORKFLOW_POLICY.retry.retryOn],
      allowUnsafe: retry.allowUnsafe ?? false,
    },
    onFailure: raw.onFailure ?? 'INHERIT',
  };
  if (
    policy.condition &&
    (!VARIABLE_NAME.test(policy.condition.variable ?? '') ||
      !CONDITION_OPERATORS.has(policy.condition.operator) ||
      typeof policy.condition.value !== 'string' ||
      policy.condition.value.length > 120 ||
      !['SKIP', 'STOP'].includes(policy.condition.onFalse))
  )
    throw Error('WORKFLOW_CONDITION_INVALID');
  if (!Number.isInteger(policy.delayMs) || policy.delayMs < 0 || policy.delayMs > 10000)
    throw Error('WORKFLOW_DELAY_INVALID');
  if (
    !Number.isInteger(policy.retry.maxRetries) ||
    policy.retry.maxRetries < 0 ||
    policy.retry.maxRetries > 3 ||
    !Number.isInteger(policy.retry.baseDelayMs) ||
    policy.retry.baseDelayMs < 0 ||
    policy.retry.baseDelayMs > 3000 ||
    typeof policy.retry.allowUnsafe !== 'boolean' ||
    !Array.isArray(policy.retry.retryOn) ||
    policy.retry.retryOn.length > 5 ||
    new Set(policy.retry.retryOn).size !== policy.retry.retryOn.length ||
    !policy.retry.retryOn.every((x) => RETRY_CATEGORIES.has(x))
  )
    throw Error('WORKFLOW_RETRY_INVALID');
  if (!['INHERIT', 'STOP', 'CONTINUE'].includes(policy.onFailure))
    throw Error('WORKFLOW_FAILURE_POLICY_INVALID');
  return policy;
}

export function validateWorkflowMethod(method, policy) {
  const p = normalizeWorkflowPolicy(policy);
  if (!SAFE_METHODS.has(method) && p.retry.maxRetries > 0 && !p.retry.allowUnsafe) {
    throw Error('WORKFLOW_UNSAFE_RETRY_CONFIRMATION_REQUIRED');
  }
  return p;
}

export function checkWorkflowCondition(condition, values) {
  if (!condition) return true;
  const present =
    Object.hasOwn(values ?? {}, condition.variable) &&
    values[condition.variable] !== null &&
    values[condition.variable] !== undefined;
  if (condition.operator === 'EXISTS') return present;
  if (condition.operator === 'NOT_EXISTS') return !present;
  if (!present) return false;
  const actual = String(values[condition.variable]);
  const expected = String(condition.value ?? '');
  if (condition.operator === 'EQ') return actual === expected;
  if (condition.operator === 'NEQ') return actual !== expected;
  if (actual.trim() === '' || expected.trim() === '') return false;
  const a = Number(actual),
    b = Number(expected);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return (
    { LT: () => a < b, LTE: () => a <= b, GT: () => a > b, GTE: () => a >= b }[condition.operator]?.() ??
    false
  );
}

export function failureCategory(errorCode, httpStatus, passed) {
  if (passed) return null;
  if (httpStatus === 429) return 'HTTP_429';
  if (Number.isInteger(httpStatus) && httpStatus >= 500 && httpStatus <= 599) return 'HTTP_5XX';
  const code = String(errorCode ?? '').toUpperCase();
  if (/TIMEOUT|ETIMEDOUT|ABORTED|ABORT_ERR|DEADLINE/.test(code)) return 'TIMEOUT';
  if (/NETWORK|FETCH|ECONN|EAI_|ENOTFOUND|DNS|SOCKET|UND_ERR/.test(code)) return 'NETWORK';
  if (Number.isInteger(httpStatus) && httpStatus > 0) return 'ASSERTION_FAILED';
  return null;
}

export function shouldRetryWorkflow({ method, policy, attempt, errorCode, httpStatus, passed }) {
  const p = normalizeWorkflowPolicy(policy);
  if (passed || attempt > p.retry.maxRetries || (!SAFE_METHODS.has(method) && !p.retry.allowUnsafe))
    return false;
  const category = failureCategory(errorCode, httpStatus, passed);
  return Boolean(category && p.retry.retryOn.includes(category));
}

export function retryDelayMs(policy, retryIndex) {
  const p = normalizeWorkflowPolicy(policy);
  return Math.min(5000, p.retry.baseDelayMs * 2 ** Math.max(0, retryIndex - 1));
}

export function shouldStopOnStepFailure(globalStopOnFailure, policy) {
  const p = normalizeWorkflowPolicy(policy);
  return p.onFailure === 'STOP' || (p.onFailure === 'INHERIT' && Boolean(globalStopOnFailure));
}
