import { rateLimit } from 'express-rate-limit';
import { HttpError } from '../utils/HttpError.js';

const activeByUser = new Map();
let activeGlobal = 0;
const MAX_ACTIVE_PER_USER = 2;
const MAX_ACTIVE_GLOBAL = 10;

export const executionRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.user.id,
  handler: (_req, _res, next) => next(new HttpError(429, 'RATE_LIMITED', 'Execution rate limit exceeded')),
});

const pending = [];
const MAX_PENDING = 64;
const DEFAULT_WAIT_MS = 35_000;

function capacityFor(userId) {
  return (activeByUser.get(userId) ?? 0) < MAX_ACTIVE_PER_USER && activeGlobal < MAX_ACTIVE_GLOBAL;
}
function reserve(userId) {
  activeByUser.set(userId, (activeByUser.get(userId) ?? 0) + 1);
  activeGlobal += 1;
}
function queueError(code) {
  return Object.assign(new Error(code), { code });
}
function drain() {
  // Oldest *eligible* background waiter wins. A busy user cannot block another user.
  for (let i = 0; i < pending.length; ) {
    const waiter = pending[i];
    if (!capacityFor(waiter.userId)) {
      i += 1;
      continue;
    }
    pending.splice(i, 1);
    waiter.cleanup();
    reserve(waiter.userId);
    waiter.resolve();
  }
}
function release(userId) {
  const next = (activeByUser.get(userId) ?? 1) - 1;
  if (next > 0) activeByUser.set(userId, next);
  else activeByUser.delete(userId);
  activeGlobal -= 1;
  drain();
}
async function acquire(userId, { mode, waitTimeoutMs, shouldCancel }) {
  if (mode !== 'wait') {
    if (!capacityFor(userId))
      throw new HttpError(429, 'EXECUTION_BUSY', 'Too many concurrent API executions');
    reserve(userId);
    return;
  }
  if (shouldCancel && (await shouldCancel())) throw queueError('WORKFLOW_CANCELLED');
  // Check capacity *after* async cancellation check, to avoid racing concurrent executions.
  if (capacityFor(userId) && pending.every((w) => w.userId !== userId)) {
    reserve(userId);
    return;
  }
  if (pending.length >= MAX_PENDING) throw queueError('EXECUTION_QUEUE_TIMEOUT');
  const timeout = Number.isInteger(waitTimeoutMs)
    ? Math.max(1, Math.min(60_000, waitTimeoutMs))
    : DEFAULT_WAIT_MS;
  await new Promise((resolve, reject) => {
    const waiter = { userId, resolve, cleanup: () => {} };
    let polling = false;
    const forget = (error) => {
      const index = pending.indexOf(waiter);
      if (index < 0) return;
      pending.splice(index, 1);
      waiter.cleanup();
      reject(error);
      drain();
    };
    const timer = setTimeout(() => forget(queueError('EXECUTION_QUEUE_TIMEOUT')), timeout);
    const interval = shouldCancel
      ? setInterval(async () => {
          if (polling || !pending.includes(waiter)) return;
          polling = true;
          try {
            if (await shouldCancel()) forget(queueError('WORKFLOW_CANCELLED'));
          } catch {
            forget(queueError('WORKFLOW_CANCELLED'));
          } finally {
            polling = false;
          }
        }, 500)
      : null;
    waiter.cleanup = () => {
      clearTimeout(timer);
      if (interval) clearInterval(interval);
    };
    pending.push(waiter);
    drain();
  });
  // A slot is already reserved by drain(). Calling code must release it on cancellation.
}

export async function withExecutionSlot(userId, callback, options = {}) {
  await acquire(userId, options);
  try {
    if (options.shouldCancel && (await options.shouldCancel())) throw queueError('WORKFLOW_CANCELLED');
    return await callback();
  } finally {
    release(userId);
  }
}
