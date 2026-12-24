import { checkWorkflowCondition, normalizeWorkflowPolicy, retryDelayMs, shouldRetryWorkflow } from './workflowPolicy.js';

export class WorkflowCancelled extends Error {
  constructor() { super('WORKFLOW_CANCELLED'); this.code = 'WORKFLOW_CANCELLED'; }
}

const SAFE_CODES = new Set([
  'REQUEST_NOT_FOUND', 'UNSAFE_TARGET', 'EXECUTION_BUSY', 'RATE_LIMITED',
  'INVALID_REQUEST_CONFIG', 'REQUEST_CHANGED', 'VARIABLE_MISSING',
  'VARIABLE_UNRESOLVED', 'EXTRACTION_NOT_JSON', 'EXTRACTION_PATH_MISSING',
  'EXTRACTION_TYPE_INVALID', 'EXTRACTION_RULE_INVALID',
  'EXTRACTION_VALUE_TOO_LONG', 'EXTRACTION_BODY_INVALID',
  'ENVIRONMENT_UNAVAILABLE', 'REQUEST_TIMEOUT', 'TIMEOUT', 'DNS_ERROR',
  'RESPONSE_TOO_LARGE', 'NETWORK_ERROR',
]);
export function publicWorkflowError(code) {
  return SAFE_CODES.has(code) ? code : 'EXECUTION_FAILED';
}

// Delays are interruptible. Caller checks the persisted cancel flag; no JS scripts or secrets are stored.
export async function interruptibleWait(ms, isCancelled, sleep = n => new Promise(resolve => setTimeout(resolve, n))) {
  let remaining = ms;
  if (await isCancelled()) throw new WorkflowCancelled();
  while (remaining > 0) {
    const chunk = Math.min(500, remaining);
    await sleep(chunk);
    remaining -= chunk;
    if (await isCancelled()) throw new WorkflowCancelled();
  }
}

// Returns only public metadata about each attempt. Raw results stay in memory until caller consumes them.
export async function executeWorkflowStep({ policy: rawPolicy, method, values, execute, isCancelled, onAttempt = async () => {}, sleep }) {
  const policy = normalizeWorkflowPolicy(rawPolicy);
  if (!checkWorkflowCondition(policy.condition, values)) {
    return { kind: policy.condition.onFalse === 'STOP' ? 'BLOCKED' : 'SKIPPED', attempts: [], result: null };
  }
  await interruptibleWait(policy.delayMs, isCancelled, sleep);
  const attempts = [];
  for (let attempt = 1; attempt <= policy.retry.maxRetries + 1; attempt++) {
    if (await isCancelled()) throw new WorkflowCancelled();
    let result = null, exceptionCode = null, rawExceptionCode = null;
    try { result = await execute(); }
    catch (error) { exceptionCode = publicWorkflowError(error?.code); rawExceptionCode = error?.code; }
    const passed = Boolean(result?.isSuccess);
    const httpStatus = Number.isInteger(result?.statusCode) ? result.statusCode : null;
    const errorCode = passed ? null : exceptionCode || publicWorkflowError(result?.errorMessage);
    const entry = {
      attempt, status: passed ? 'PASSED' : 'FAILED',
      httpStatus,
      responseTimeMs: Number.isFinite(result?.responseTimeMs) ? Math.max(0, Math.round(result.responseTimeMs)) : null,
      errorCode,
    };
    attempts.push(entry);
    await onAttempt(attempts.map(x => ({ ...x })));
    if (!shouldRetryWorkflow({ method, policy, attempt, errorCode: rawExceptionCode || result?.errorMessage, httpStatus, passed })) {
      return { kind: 'COMPLETE', passed, result, errorCode, attempts };
    }
    await interruptibleWait(retryDelayMs(policy, attempt), isCancelled, sleep);
  }
  throw Error('WORKFLOW_UNREACHABLE');
}
