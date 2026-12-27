import { prisma } from '../lib/prisma.js';
import { withSerializableTransaction } from '../lib/transaction.js';
import { queueTelegramForNotification } from './telegramAlerts.service.js';
import { decryptRequestForExecution } from '../lib/secretsVault.js';
import { safeHttpRequest } from '../lib/safeHttpClient.js';
import { parseMockUrl } from '../lib/mockEngine.js';
import { dispatchMockRequest } from './mockServers.service.js';
import { evaluateAssertions } from './assertion.service.js';
import { validateTargetUrl, UnsafeTargetError } from '../lib/ssrfGuard.js';
import { withExecutionSlot } from '../middleware/executionLimit.middleware.js';
import { safeFailureCode, stateAfterCheck } from '../lib/monitorRules.js';
import { incidentEvent, incidentReason, notificationMessage } from '../lib/incidentTransition.js';

// Insert delivery jobs atomically with the Notification. Push network delivery
// happens later in a separate worker, never inside this transaction.
async function queuePushForNotification(tx, userId, notificationId) {
  const subs = await tx.pushSubscription.findMany({ where: { userId }, select: { id: true } });
  if (!subs.length) return;
  await tx.pushDelivery.createMany({
    data: subs.map(({ id }) => ({ notificationId, subscriptionId: id })),
    skipDuplicates: true,
  });
}

// Idempotent transitions; a partial unique index in schema.prisma additionally
// enforces at most one OPEN incident per monitor across processes.
async function writeMonitorCheck(monitorId, outcome) {
  // Retry the *entire* DB transaction, never repeat the HTTP/mock request.
  return withSerializableTransaction(async (tx) => {
    const latest = await tx.monitor.findUnique({
      where: { id: monitorId },
      select: {
        id: true,
        isEnabled: true,
        status: true,
        consecutiveFailures: true,
        consecutiveSuccesses: true,
        failureThreshold: true,
        recoveryThreshold: true,
        request: {
          select: { project: { select: { workspace: { select: { ownerId: true } } } } },
        },
      },
    });
    if (!latest?.isEnabled) return null;

    const next = stateAfterCheck(latest, outcome.isSuccess);
    const check = await tx.monitorCheck.create({
      data: { monitorId, ...outcome },
      select: { id: true, checkedAt: true, statusCode: true, isSuccess: true },
    });
    await tx.monitor.update({ where: { id: monitorId }, data: next });

    const event = incidentEvent(latest.status, next.status);
    if (event === 'OPENED') {
      // A prior incident can remain OPEN if the monitor was re-enabled and
      // its status reset to UNKNOWN. Do not create another alert in that case.
      const alreadyOpen = await tx.incident.findFirst({
        where: { monitorId, status: 'OPEN' },
        select: { id: true },
      });
      if (!alreadyOpen) {
        const incident = await tx.incident.create({
          data: { monitorId, status: 'OPEN', reason: incidentReason() },
          select: { id: true },
        });
        const notice = await tx.notification.create({
          data: {
            incidentId: incident.id,
            userId: latest.request.project.workspace.ownerId,
            type: 'OPENED',
            message: notificationMessage('OPENED'),
          },
          select: { id: true },
        });
        await queuePushForNotification(tx, latest.request.project.workspace.ownerId, notice.id);
        await queueTelegramForNotification(tx, latest.request.project.workspace.ownerId, notice.id, 'OPENED');
      }
    } else if (next.status === 'UP' && latest.status !== 'UP') {
      // Also handles disabled/re-enabled monitors: status may be UNKNOWN
      // while an incident from an earlier DOWN period is still OPEN.
      const openIncident = await tx.incident.findFirst({
        where: { monitorId, status: 'OPEN' },
        select: { id: true },
      });
      if (openIncident) {
        const closed = await tx.incident.updateMany({
          where: { id: openIncident.id, status: 'OPEN' },
          data: { status: 'RESOLVED', resolvedAt: new Date() },
        });
        if (closed.count === 1) {
          const notice = await tx.notification.create({
            data: {
              incidentId: openIncident.id,
              userId: latest.request.project.workspace.ownerId,
              type: 'RESOLVED',
              message: notificationMessage('RESOLVED'),
            },
            select: { id: true },
          });
          await queuePushForNotification(tx, latest.request.project.workspace.ownerId, notice.id);
          await queueTelegramForNotification(
            tx,
            latest.request.project.workspace.ownerId,
            notice.id,
            'RESOLVED',
          );
        }
      }
    }
    return check;
  });
}

// Scheduler already claimed the due interval in PostgreSQL. Never store raw
// HTTP response, URL, headers, secrets, or assertion actual JSON values.
export async function runClaimedMonitor(monitorId, { shouldCancel = null } = {}) {
  const lookup = {
    where: { id: monitorId },
    select: {
      id: true,
      isEnabled: true,
      timeoutMs: true,
      request: {
        select: {
          id: true,
          method: true,
          url: true,
          headers: true,
          body: true,
          project: { select: { workspace: { select: { ownerId: true } } } },
          assertions: {
            select: {
              id: true,
              type: true,
              operator: true,
              target: true,
              expectedValue: true,
              isEnabled: true,
            },
          },
        },
      },
    },
  };
  const monitor = await prisma.monitor.findUnique(lookup);
  if (!monitor?.isEnabled) return null;
  const ownerId = monitor.request.project.workspace.ownerId;

  return withExecutionSlot(
    ownerId,
    async () => {
      // The monitor or its saved request might have changed while waiting.
      // Re-read under the acquired slot before any HTTP/mock side effect.
      const current = await prisma.monitor.findUnique(lookup);
      if (!current?.isEnabled || current.request.project.workspace.ownerId !== ownerId) return null;
      let statusCode = null;
      let responseTimeMs = null;
      let isSuccess = false;
      let errorMessage = null;
      const started = performance.now();
      try {
        const target = decryptRequestForExecution(current.request);
        // Virtual Mock URLs are dispatched in-process under the monitor owner's account.
        // No DNS or HTTP request is made to the .invalid host; all other URLs retain SSRF checks.
        const virtualMock = parseMockUrl(target.url);
        if (!virtualMock) validateTargetUrl(target.url);
        const result = virtualMock
          ? await dispatchMockRequest(ownerId, target)
          : await safeHttpRequest({ ...target, timeoutMs: current.timeoutMs });
        // Virtual Mock execution has its own bounded delay. Compare the actual
        // elapsed execution time with this monitor's timeout before marking UP.
        // Keep the Mock execution in-process; never weaken the outbound SSRF guard.
        if (virtualMock && result.responseTimeMs > current.timeoutMs) {
          throw Object.assign(new Error('Mock timeout'), { code: 'TIMEOUT' });
        }
        statusCode = result.statusCode;
        responseTimeMs = result.responseTimeMs;
        isSuccess = evaluateAssertions(current.request.assertions, result).isSuccess;
      } catch (error) {
        errorMessage = error instanceof UnsafeTargetError ? 'UNSAFE_TARGET' : safeFailureCode(error);
        responseTimeMs = Math.round(performance.now() - started);
      }
      return writeMonitorCheck(monitorId, { statusCode, responseTimeMs, isSuccess, errorMessage });
    },
    { mode: 'wait', waitTimeoutMs: 35_000, shouldCancel },
  );
}
