import { monitorOwnerScope } from '../lib/ownershipScopes.js';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../utils/HttpError.js';
import {
  analyzeRuns,
  publicRun,
  publicStep,
  publicCode,
  REPORT_SAMPLE_LIMIT,
  sanitizedAiContext,
  localInsights,
} from '../lib/reportAnalytics.js';

const stepSelect = {
  id: true,
  position: true,
  requestId: true,
  name: true,
  method: true,
  status: true,
  httpStatus: true,
  responseTimeMs: true,
  errorCode: true,
  attempts: true,
  retryLog: true,
  skipReason: true,
  startedAt: true,
  finishedAt: true,
  assertions: true,
};
const runSelect = {
  id: true,
  collectionId: true,
  status: true,
  createdAt: true,
  startedAt: true,
  finishedAt: true,
  collection: { select: { name: true } },
  steps: { orderBy: { position: 'asc' }, select: stepSelect },
};
function since(range, now = new Date()) {
  const n = new Date(now);
  n.setUTCHours(0, 0, 0, 0);
  n.setUTCDate(n.getUTCDate() - (range - 1));
  return n;
}
function whereFor(userId, params) {
  return {
    userId,
    createdAt: { gte: since(params.range || 30) },
    ...(params.collectionId ? { collectionId: params.collectionId } : {}),
  };
}
async function ensureCollection(userId, collectionId) {
  if (!collectionId) return;
  const found = await prisma.testCollection.findFirst({
    where: { id: collectionId, userId },
    select: { id: true },
  });
  if (!found) throw new HttpError(404, 'COLLECTION_NOT_FOUND', 'Không tìm thấy Collection.');
}
async function monitorCorrelation(userId, requestIds, range) {
  if (!requestIds.length) return {};
  const list = await prisma.monitor.findMany({
    where: { requestId: { in: requestIds.slice(0, 20) }, ...monitorOwnerScope(userId) },
    take: 60,
    select: { id: true, requestId: true, status: true },
  });
  if (!list.length) return {};
  const grouped = await prisma.incident.groupBy({
    by: ['monitorId', 'status'],
    where: { monitorId: { in: list.map((m) => m.id) }, startedAt: { gte: since(range) } },
    _count: { _all: true },
  });
  const byMonitor = new Map(list.map((m) => [m.id, m.requestId]));
  const result = {};
  for (const m of list) {
    const v = result[m.requestId] ?? { monitorCount: 0, activeIncidents: 0, incidentsInPeriod: 0 };
    v.monitorCount++;
    result[m.requestId] = v;
  }
  for (const g of grouped) {
    const id = byMonitor.get(g.monitorId);
    if (!id) continue;
    const v = result[id];
    v.incidentsInPeriod += g._count._all;
    if (g.status === 'OPEN') v.activeIncidents += g._count._all;
  }
  return result;
}
export async function reportOverview(userId, params) {
  await ensureCollection(userId, params.collectionId);
  const where = whereFor(userId, params);
  const [runs, totalMatching] = await Promise.all([
    prisma.testRun.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: REPORT_SAMPLE_LIMIT,
      select: runSelect,
    }),
    prisma.testRun.count({ where }),
  ]);
  const report = analyzeRuns(runs, { range: params.range, totalMatching });
  const ids = [...new Set([...report.slowest, ...report.flaky].map((x) => x.requestId))];
  let correlation = {};
  try {
    correlation = await monitorCorrelation(userId, ids, params.range);
  } catch {
    /* Report must remain available if optional Monitor correlation fails. */
  }
  return {
    ...report,
    slowest: report.slowest.map((x) => ({ ...x, monitor: correlation[x.requestId] ?? null })),
    flaky: report.flaky.map((x) => ({ ...x, monitor: correlation[x.requestId] ?? null })),
    insights: localInsights(report),
  };
}
export async function reportHistory(userId, params) {
  await ensureCollection(userId, params.collectionId);
  const where = {
    ...whereFor(userId, params),
    ...(params.status && params.status !== 'ALL' ? { status: params.status } : {}),
    ...(params.search
      ? { collection: { is: { name: { contains: params.search, mode: 'insensitive' } } } }
      : {}),
  };
  const [runs, total] = await Promise.all([
    prisma.testRun.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      select: runSelect,
    }),
    prisma.testRun.count({ where }),
  ]);
  return {
    items: runs.map(publicRun),
    page: params.page,
    limit: params.limit,
    total,
    hasMore: params.page * params.limit < total,
  };
}
export async function reportDetail(userId, id) {
  const run = await prisma.testRun.findFirst({ where: { id, userId }, select: runSelect });
  if (!run)
    throw new HttpError(404, 'RUN_NOT_FOUND', 'Không tìm thấy lượt chạy hoặc không có quyền truy cập.');
  return { ...publicRun(run), steps: run.steps.map(publicStep) };
}
export async function reportCompare(userId, left, right) {
  const [a, b] = await Promise.all([
    prisma.testRun.findFirst({ where: { id: left, userId }, select: runSelect }),
    prisma.testRun.findFirst({ where: { id: right, userId }, select: runSelect }),
  ]);
  if (!a || !b) throw new HttpError(404, 'RUN_NOT_FOUND', 'Không tìm thấy một trong hai lượt chạy.');
  if (a.collectionId !== b.collectionId)
    throw new HttpError(400, 'DIFFERENT_COLLECTIONS', 'Chỉ so sánh hai lượt chạy cùng Collection.');
  const byId = new Map(a.steps.map((s) => [s.requestId, s]));
  const after = new Map(b.steps.map((s) => [s.requestId, s]));
  const ids = [...new Set([...byId.keys(), ...after.keys()])];
  const delta = {
    passed:
      b.steps.filter((s) => s.status === 'PASSED').length -
      a.steps.filter((s) => s.status === 'PASSED').length,
    failed:
      b.steps.filter((s) => s.status === 'FAILED').length -
      a.steps.filter((s) => s.status === 'FAILED').length,
    durationMs: (publicRun(b).durationMs ?? 0) - (publicRun(a).durationMs ?? 0),
  };
  return {
    before: publicRun(a),
    after: publicRun(b),
    delta,
    steps: ids.map((id) => {
      const old = byId.get(id),
        next = after.get(id);
      return {
        requestId: id,
        name: (next ?? old)?.name,
        method: (next ?? old)?.method,
        before: old?.status ?? null,
        after: next?.status ?? null,
        beforeMs: old?.responseTimeMs ?? null,
        afterMs: next?.responseTimeMs ?? null,
        beforeRetries: Math.max(0, (old?.attempts ?? 0) - 1),
        afterRetries: Math.max(0, (next?.attempts ?? 0) - 1),
      };
    }),
  };
}
export async function reportAiContext(userId, params) {
  let report;
  let extra = {};
  if (params.scope === 'run') {
    const entry = await prisma.testRun.findFirst({ where: { id: params.runId, userId }, select: runSelect });
    if (!entry) throw new HttpError(404, 'RUN_NOT_FOUND', 'Không tìm thấy lượt chạy.');
    report = analyzeRuns([entry], { range: 30, totalMatching: 1 });
    extra = {
      steps: entry.steps.map((s) => ({
        position: s.position + 1,
        status: s.status,
        httpStatus: s.httpStatus,
        responseTimeMs: s.responseTimeMs,
        errorCode: publicCode(s.errorCode),
        attempts: s.attempts ?? 0,
        skipReason: publicCode(s.skipReason),
        failedAssertions: Array.isArray(s.assertions)
          ? s.assertions.filter((x) => x.passed === false).length
          : 0,
      })),
    };
  } else if (params.scope === 'compare') {
    const data = await Promise.all(
      [params.left, params.right].map((id) =>
        prisma.testRun.findFirst({ where: { id, userId }, select: runSelect }),
      ),
    );
    if (data.some((x) => !x)) throw new HttpError(404, 'RUN_NOT_FOUND', 'Không tìm thấy lượt chạy.');
    if (data[0].collectionId !== data[1].collectionId)
      throw new HttpError(400, 'DIFFERENT_COLLECTIONS', 'Chỉ so sánh hai lượt chạy cùng Collection.');
    report = analyzeRuns(data, { range: 30, totalMatching: 2 });
    const before = new Map(data[0].steps.map((s) => [s.requestId, s]));
    const after = new Map(data[1].steps.map((s) => [s.requestId, s]));
    const keys = [...new Set([...before.keys(), ...after.keys()])].slice(0, 30);
    extra = {
      comparison: {
        beforeStatus: data[0].status,
        afterStatus: data[1].status,
        steps: keys.map((id, index) => {
          const a = before.get(id),
            b = after.get(id);
          return {
            step: index + 1,
            beforeStatus: a?.status ?? null,
            afterStatus: b?.status ?? null,
            beforeMs: a?.responseTimeMs ?? null,
            afterMs: b?.responseTimeMs ?? null,
            beforeRetries: Math.max(0, (a?.attempts ?? 0) - 1),
            afterRetries: Math.max(0, (b?.attempts ?? 0) - 1),
          };
        }),
      },
    };
  } else {
    await ensureCollection(userId, params.collectionId);
    const where = whereFor(userId, {
      range: params.range ?? 30,
      collectionId: params.scope === 'collection' ? params.collectionId : null,
    });
    const [runs, totalMatching] = await Promise.all([
      prisma.testRun.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: REPORT_SAMPLE_LIMIT,
        select: runSelect,
      }),
      prisma.testRun.count({ where }),
    ]);
    report = analyzeRuns(runs, { range: params.range ?? 30, totalMatching });
  }
  return {
    context: { ...sanitizedAiContext(report, params.scope), ...extra },
    rules: localInsights(report),
    report,
  };
}
export async function reportCollections(userId) {
  return prisma.testCollection.findMany({
    where: { userId },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    take: 100,
    select: { id: true, name: true },
  });
}
// Bounded export: all matching runs up to sample cap, not merely one visible page.
export async function reportExportRuns(userId, params) {
  await ensureCollection(userId, params.collectionId);
  const where = whereFor(userId, params);
  const [runs, totalMatching] = await Promise.all([
    prisma.testRun.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: REPORT_SAMPLE_LIMIT,
      select: runSelect,
    }),
    prisma.testRun.count({ where }),
  ]);
  return { items: runs.map(publicRun), totalMatching, truncated: totalMatching > runs.length };
}
