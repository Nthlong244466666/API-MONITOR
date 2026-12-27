import { prisma } from '../lib/prisma.js';

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export async function cleanupAuthSessions() {
  const now = new Date();
  const revokedCutoff = new Date(Date.now() - SEVEN_DAYS_MS);

  const result = await prisma.authSession.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: now } },
        { absoluteExpiresAt: { lt: now } },
        { revokedAt: { lt: revokedCutoff } },
      ],
    },
  });

  // Remove expired one-time OAuth attempts as well as login sessions.
  // Never log state, code verifier or nonce.
  const expiredOauth = await prisma.socialOauthAttempt.deleteMany({
    where: { expiresAt: { lt: now } },
  });

  if (result.count > 0 || expiredOauth.count > 0) {
    console.log(
      `[Session Cleanup] Removed ${result.count} sessions; ${expiredOauth.count} expired OAuth attempts`,
    );
  }
}

let cleanupTimer = null;
let cleanupInFlight = null;
let stopping = false;

async function runCleanup() {
  if (stopping || cleanupInFlight) return;
  const task = cleanupAuthSessions()
    .then(async () => {
      // Destructive history cleanup is strictly opt-in. Preserve login/OAuth cleanup.
      if (process.env.HISTORY_RETENTION_ENABLED !== 'true') return;
      const { cleanupOldHistory } = await import('./historyRetention.js');
      const results = await cleanupOldHistory();
      if (results.monitorChecks || results.requestExecutions)
        console.log(
          '[History Retention] summarized and removed',
          results.monitorChecks,
          'checks;',
          results.requestExecutions,
          'executions',
        );
    })
    .catch((error) => console.error('[Session Cleanup]', error?.code ?? error?.message ?? 'ERROR'));
  cleanupInFlight = task;
  try {
    await task;
  } finally {
    if (cleanupInFlight === task) cleanupInFlight = null;
  }
}
export function startSessionCleanup() {
  if (cleanupTimer) return;
  stopping = false;
  cleanupTimer = setInterval(() => {
    void runCleanup();
  }, SIX_HOURS_MS);
  cleanupTimer.unref?.();
  void runCleanup();
}
export async function stopSessionCleanup() {
  stopping = true;
  if (cleanupTimer) clearInterval(cleanupTimer);
  cleanupTimer = null;
  if (cleanupInFlight) await cleanupInFlight;
}
