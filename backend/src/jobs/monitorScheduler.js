import { prisma } from '../lib/prisma.js';
import { runClaimedMonitor } from '../services/monitorRunner.service.js';
import { nextDueTime } from '../lib/monitorRules.js';

const POLL_MS = 5000;
const MAX_WORKERS = 4;
// Reserve one worker for other accounts even if one account has many due monitors.
const MAX_WORKERS_PER_USER = 3;
const activeByOwner = new Map();
let timer = null;
let ticking = false;
let stopped = false;
const active = new Set();

export async function schedulerTick({ now = new Date(), onError = console.error } = {}) {
  if (stopped || ticking) return;
  ticking = true;
  try {
    const slots = MAX_WORKERS - active.size;
    if (slots <= 0) return;
    // Exclude saturated owners *in the SQL query*, not just the JS loop.
    // Otherwise 20 due monitors for owner A can hide all of owner B's due jobs.
    const saturatedOwners = [...activeByOwner.entries()]
      .filter(([, count]) => count >= MAX_WORKERS_PER_USER)
      .map(([ownerId]) => ownerId);
    const due = await prisma.monitor.findMany({
      where: {
        isEnabled: true,
        nextCheckAt: { lte: now },
        ...(saturatedOwners.length
          ? {
              request: {
                is: {
                  project: {
                    is: {
                      workspace: {
                        is: {
                          ownerId: { notIn: saturatedOwners },
                        },
                      },
                    },
                  },
                },
              },
            }
          : {}),
      },
      orderBy: [{ nextCheckAt: 'asc' }, { id: 'asc' }],
      // One account may own up to 20 monitors. Look far enough to see another.
      take: Math.max(slots * 20 + 20, 40),
      select: {
        id: true,
        nextCheckAt: true,
        intervalSeconds: true,
        request: { select: { project: { select: { workspace: { select: { ownerId: true } } } } } },
      },
    });
    let launched = 0;
    for (const m of due) {
      if (stopped || launched >= slots) break;
      const ownerId = m.request?.project?.workspace?.ownerId;
      // Null ownerId only occurs in lightweight isolated test doubles.
      if (ownerId && (activeByOwner.get(ownerId) ?? 0) >= MAX_WORKERS_PER_USER) continue;
      // Optimistic atomic claim. Conditional match means another scheduler cannot claim
      // the same due slot. Claimed schedule is persisted before network traffic.
      const claimedNext = nextDueTime(now, m.intervalSeconds);
      const claim = await prisma.monitor.updateMany({
        where: { id: m.id, isEnabled: true, nextCheckAt: m.nextCheckAt },
        data: { nextCheckAt: claimedNext },
      });
      if (claim.count !== 1) continue;
      launched += 1;
      if (ownerId) activeByOwner.set(ownerId, (activeByOwner.get(ownerId) ?? 0) + 1);
      const job = runClaimedMonitor(m.id, { shouldCancel: () => stopped })
        .catch(async (error) => {
          // No network execution occurred if a capacity wait expired or was
          // aborted during shutdown. Restore this *specific* claimed due time.
          if (
            ['EXECUTION_QUEUE_TIMEOUT', 'WORKFLOW_CANCELLED', 'TRANSACTION_CONFLICT'].includes(error?.code)
          ) {
            try {
              await prisma.monitor.updateMany({
                where: { id: m.id, isEnabled: true, nextCheckAt: claimedNext },
                data: { nextCheckAt: m.nextCheckAt },
              });
            } catch (restoreError) {
              onError('Monitor due restore failed', {
                monitorId: m.id,
                code: restoreError?.code ?? 'UNEXPECTED',
              });
            }
            return;
          }
          onError('Monitor job failed', { monitorId: m.id, code: error?.code ?? 'UNEXPECTED' });
        })
        .finally(() => {
          active.delete(job);
          if (ownerId) {
            const remain = (activeByOwner.get(ownerId) ?? 1) - 1;
            if (remain > 0) activeByOwner.set(ownerId, remain);
            else activeByOwner.delete(ownerId);
          }
        });
      active.add(job);
    }
  } catch (error) {
    onError('Monitor scheduler failed', { code: error?.code ?? 'UNEXPECTED' });
  } finally {
    ticking = false;
  }
}

export function startMonitorScheduler({ onError = console.error } = {}) {
  if (timer) return;
  stopped = false;
  timer = setInterval(() => {
    void schedulerTick({ onError });
  }, POLL_MS);
  timer.unref?.();
  void schedulerTick({ onError });
}

export async function stopMonitorScheduler() {
  stopped = true;
  if (timer) clearInterval(timer);
  timer = null;
  await Promise.allSettled([...active]);
}

export function monitorSchedulerInfo() {
  return { activeJobs: active.size, running: Boolean(timer), pollMs: POLL_MS };
}
