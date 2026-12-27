import { requestOwnerScope } from '../lib/ownershipScopes.js';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../utils/HttpError.js';
import {
  MAX_COLLECTIONS,
  MAX_RUNS_PER_COLLECTION,
  MAX_STEPS,
  compareRuns,
  summarizeSteps,
} from './testingRules.js';
import { enqueueTestRun } from '../jobs/testingRunner.js';
import { validateWorkflowMethod } from './workflowPolicy.js';

const notFound = () => new HttpError(404, 'COLLECTION_NOT_FOUND', 'Không tìm thấy bộ kiểm thử.');
const owns = (userId) => ({ userId });
const selectCollection = {
  id: true,
  name: true,
  description: true,
  stopOnFailure: true,
  createdAt: true,
  updatedAt: true,
  steps: {
    orderBy: { position: 'asc' },
    select: {
      id: true,
      position: true,
      requestId: true,
      extractRules: true,
      urlTemplate: true,
      workflowPolicy: true,
    },
  },
};
const selectRun = {
  id: true,
  collectionId: true,
  environmentId: true,
  status: true,
  stopOnFailure: true,
  cancelRequested: true,
  startedAt: true,
  finishedAt: true,
  createdAt: true,
  steps: {
    orderBy: { position: 'asc' },
    select: {
      id: true,
      position: true,
      requestId: true,
      name: true,
      method: true,
      status: true,
      httpStatus: true,
      responseTimeMs: true,
      errorCode: true,
      assertions: true,
      executionId: true,
      attempts: true,
      retryLog: true,
      skipReason: true,
      startedAt: true,
      finishedAt: true,
    },
  },
};

async function ensureRequests(userId, steps, tx = prisma) {
  const ids = steps.map((x) => x.requestId);
  if (ids.length > MAX_STEPS || new Set(ids).size !== ids.length)
    throw new HttpError(400, 'INVALID_STEPS', 'Cần từ 1 đến 30 API khác nhau.');
  const list = await tx.apiRequest.findMany({
    where: { id: { in: ids }, ...requestOwnerScope(userId) },
    select: { id: true, name: true, method: true, updatedAt: true },
  });
  if (list.length !== ids.length)
    throw new HttpError(404, 'REQUEST_NOT_FOUND', 'Một số API không thuộc tài khoản hoặc đã bị xóa.');
  const byId = new Map(list.map((x) => [x.id, x]));
  for (const step of steps) {
    try {
      validateWorkflowMethod(byId.get(step.requestId).method, step.workflowPolicy);
    } catch {
      throw new HttpError(
        400,
        'WORKFLOW_POLICY_INVALID',
        'Workflow không hợp lệ hoặc yêu cầu xác nhận Retry cho phương thức có thể thay đổi dữ liệu.',
      );
    }
  }
  return new Map(list.map((x) => [x.id, x]));
}
export async function listCollections(userId, { search = '', page = 1, limit = 20, runState = 'ALL' } = {}) {
  const where = {
    ...owns(userId),
    scenario: { is: null },
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    ...(runState === 'HAS_RUNS'
      ? { runs: { some: {} } }
      : runState === 'NEVER_RUN'
        ? { runs: { none: {} } }
        : {}),
  };
  const [items, total] = await Promise.all([
    prisma.testCollection.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: { ...selectCollection, _count: { select: { runs: true } } },
    }),
    prisma.testCollection.count({ where }),
  ]);
  return { items, total, page, limit };
}
export async function getCollection(userId, id) {
  const item = await prisma.testCollection.findFirst({
    where: { id, ...owns(userId) },
    select: selectCollection,
  });
  if (!item) throw notFound();
  const ids = item.steps.map((step) => step.requestId);
  const requests = await prisma.apiRequest.findMany({
    where: { id: { in: ids }, ...requestOwnerScope(userId) },
    select: { id: true, name: true, method: true },
  });
  const names = new Map(requests.map((request) => [request.id, request]));
  return {
    ...item,
    steps: item.steps.map((step) => ({
      ...step,
      name: names.get(step.requestId)?.name ?? 'API đã bị xóa',
      method: names.get(step.requestId)?.method ?? null,
    })),
  };
}
export async function createCollection(userId, data) {
  await ensureRequests(userId, data.steps);
  return prisma.$transaction(async (tx) => {
    const count = await tx.testCollection.count({ where: owns(userId) });
    if (count >= MAX_COLLECTIONS)
      throw new HttpError(409, 'COLLECTION_LIMIT', 'Đã đạt giới hạn 100 Collection.');
    return tx.testCollection.create({
      data: {
        userId,
        name: data.name,
        description: data.description ?? '',
        stopOnFailure: data.stopOnFailure ?? false,
        steps: {
          create: data.steps.map((s, i) => ({
            requestId: s.requestId,
            position: i,
            extractRules: s.extractRules ?? [],
            urlTemplate: s.urlTemplate || null,
            workflowPolicy: s.workflowPolicy ?? undefined,
          })),
        },
      },
      select: selectCollection,
    });
  });
}
export async function updateCollection(userId, id, data) {
  if (await prisma.testScenario.count({ where: { userId, collectionId: id } }))
    throw new HttpError(
      409,
      'SCENARIO_MANAGED_COLLECTION',
      'Chỉnh sửa Scenario trong Scenarios & Regression.',
    );
  await getCollection(userId, id);
  // Changing the step list during execution would make the displayed collection diverge.
  const active = await prisma.testRun.count({
    where: { collectionId: id, userId, status: { in: ['PENDING', 'RUNNING'] } },
  });
  if (active) throw new HttpError(409, 'RUN_ACTIVE', 'Không sửa Collection khi đang chạy.');
  if (data.steps) await ensureRequests(userId, data.steps);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.testCollection.updateMany({
      where: { id, userId },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.stopOnFailure !== undefined ? { stopOnFailure: data.stopOnFailure } : {}),
      },
    });
    if (!updated.count) throw notFound();
    if (data.steps) {
      await tx.testCollectionStep.deleteMany({ where: { collectionId: id } });
      await tx.testCollectionStep.createMany({
        data: data.steps.map((s, i) => ({
          collectionId: id,
          requestId: s.requestId,
          position: i,
          extractRules: s.extractRules ?? [],
          urlTemplate: s.urlTemplate || null,
          workflowPolicy: s.workflowPolicy ?? undefined,
        })),
      });
    }
    return tx.testCollection.findUnique({ where: { id }, select: selectCollection });
  });
}
export async function deleteCollection(userId, id) {
  if (await prisma.testScenario.count({ where: { userId, collectionId: id } }))
    throw new HttpError(409, 'SCENARIO_MANAGED_COLLECTION', 'Xóa Scenario trong Scenarios & Regression.');
  try {
    return await prisma.$transaction(
      async (tx) => {
        const active = await tx.testRun.count({
          where: { collectionId: id, userId, status: { in: ['PENDING', 'RUNNING'] } },
        });
        if (active) throw new HttpError(409, 'RUN_ACTIVE', 'Không thể xóa Collection khi đang chạy.');
        // Deletion intentionally also removes run history; the UI asks for confirmation.
        const deleted = await tx.testCollection.deleteMany({ where: { id, userId } });
        if (!deleted.count) throw notFound();
        return { deleted: true };
      },
      { isolationLevel: 'Serializable' },
    );
  } catch (error) {
    if (error?.code === 'P2034')
      throw new HttpError(409, 'COLLECTION_BUSY', 'Collection vừa được thay đổi. Hãy thử lại.');
    throw error;
  }
}
export async function createRun(
  userId,
  collectionId,
  environmentId = null,
  iterationDataCiphertext = null,
  internalScenario = false,
  scenarioIterationId = null,
) {
  if (environmentId) {
    const env = await prisma.apiEnvironment.findFirst({
      where: { id: environmentId, userId },
      select: { id: true },
    });
    if (!env) throw new HttpError(404, 'ENVIRONMENT_NOT_FOUND', 'Không tìm thấy môi trường.');
  }
  const collection = await getCollection(userId, collectionId);
  if (!internalScenario && (await prisma.testScenario.count({ where: { userId, collectionId } })))
    throw new HttpError(409, 'SCENARIO_MANAGED_COLLECTION', 'Chạy Scenario trong Scenarios & Regression.');
  if (!collection.steps.length)
    throw new HttpError(400, 'EMPTY_COLLECTION', 'Collection chưa có bước kiểm thử.');
  const refs = await ensureRequests(
    userId,
    internalScenario
      ? [...new Map(collection.steps.map((step) => [step.requestId, step])).values()]
      : collection.steps,
  );
  const active = await prisma.testRun.count({ where: { userId, status: { in: ['PENDING', 'RUNNING'] } } });
  if (active)
    throw new HttpError(409, 'RUN_ALREADY_ACTIVE', 'Tài khoản đang có lượt kiểm thử chưa hoàn tất.');
  const count = await prisma.testRun.count({ where: { collectionId } });
  if (count >= MAX_RUNS_PER_COLLECTION)
    throw new HttpError(
      409,
      'RUN_HISTORY_LIMIT',
      'Lịch sử đã đạt giới hạn 200 lần. Hãy xuất báo cáo rồi xóa Collection cũ nếu cần.',
    );
  let run;
  try {
    // Unique activeRunUserId enforced by PostgreSQL: concurrent requests cannot launch
    // a second active run for the same user, even across backend processes.
    run = await prisma.$transaction(async (tx) => {
      const created = await tx.testRun.create({
        data: {
          collectionId,
          userId,
          environmentId,
          activeRunUserId: userId,
          iterationDataCiphertext,
          stopOnFailure: collection.stopOnFailure,
          steps: {
            create: collection.steps.map((s, i) => ({
              position: i,
              requestId: s.requestId,
              requestUpdatedAt: refs.get(s.requestId).updatedAt,
              extractRules: s.extractRules ?? [],
              urlTemplate: s.urlTemplate || null,
              workflowPolicy: s.workflowPolicy ?? undefined,
              name: refs.get(s.requestId).name,
              method: refs.get(s.requestId).method,
            })),
          },
        },
        select: selectRun,
      });
      if (scenarioIterationId) {
        const linked = await tx.testScenarioIteration.updateMany({
          where: { id: scenarioIterationId, status: 'STARTING' },
          data: { testRunId: created.id, status: 'RUNNING' },
        });
        if (!linked.count)
          throw new HttpError(409, 'SCENARIO_ITERATION_CHANGED', 'Lượt dữ liệu đã bị thay đổi.');
      }
      return created;
    });
  } catch (error) {
    if (error?.code === 'P2002')
      throw new HttpError(409, 'RUN_ALREADY_ACTIVE', 'Tài khoản đã có lượt kiểm thử đang chờ hoặc chạy.');
    throw error;
  }
  enqueueTestRun(run.id);
  return run;
}
export async function listRuns(userId, collectionId, { page = 1, limit = 20 } = {}) {
  await getCollection(userId, collectionId);
  const where = { collectionId, userId };
  const [items, total] = await Promise.all([
    prisma.testRun.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        status: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
        steps: { select: { status: true } },
      },
    }),
    prisma.testRun.count({ where }),
  ]);
  return {
    items: items.map((r) => ({ ...r, summary: summarizeSteps(r.steps), steps: undefined })),
    total,
    page,
    limit,
  };
}
export async function getRun(userId, runId) {
  const run = await prisma.testRun.findFirst({ where: { id: runId, userId }, select: selectRun });
  if (!run) throw new HttpError(404, 'RUN_NOT_FOUND', 'Không tìm thấy lượt kiểm thử.');
  return { ...run, summary: summarizeSteps(run.steps) };
}
export async function cancelRun(userId, runId) {
  const run = await getRun(userId, runId);
  if (!['PENDING', 'RUNNING'].includes(run.status)) return run;
  // A queued run can be cancelled atomically without waiting for the worker.
  const queued = await prisma.testRun.updateMany({
    where: { id: runId, userId, status: 'PENDING' },
    data: { status: 'CANCELLED', cancelRequested: true, activeRunUserId: null, finishedAt: new Date() },
  });
  if (queued.count) {
    await prisma.testRunStep.updateMany({
      where: { runId, status: 'PENDING' },
      data: { status: 'CANCELLED', finishedAt: new Date() },
    });
  } else {
    await prisma.testRun.updateMany({
      where: { id: runId, userId, status: 'RUNNING' },
      data: { cancelRequested: true },
    });
  }
  return getRun(userId, runId);
}

export async function compareTwoRuns(userId, leftId, rightId) {
  const [a, b] = await Promise.all([getRun(userId, leftId), getRun(userId, rightId)]);
  if (a.collectionId !== b.collectionId)
    throw new HttpError(400, 'DIFFERENT_COLLECTIONS', 'Chỉ so sánh hai lần chạy của cùng Collection.');
  return compareRuns(a, b);
}
