import { prisma } from '../lib/prisma.js';
import { HttpError } from '../utils/HttpError.js';
import { MAX_COLLECTIONS, MAX_RUNS_PER_COLLECTION, MAX_STEPS, compareRuns, summarizeSteps } from './testingRules.js';
import { enqueueTestRun } from '../jobs/testingRunner.js';

const notFound = () => new HttpError(404, 'COLLECTION_NOT_FOUND', 'Không tìm thấy bộ kiểm thử.');
const owns = (userId) => ({ userId });
const selectCollection = { id: true, name: true, description: true, stopOnFailure: true, createdAt: true, updatedAt: true,
  steps: { orderBy: { position: 'asc' }, select: { id: true, position: true, requestId: true, extractRules: true, urlTemplate: true } } };
const selectRun = { id: true, collectionId: true, environmentId: true, status: true, stopOnFailure: true, cancelRequested: true, startedAt: true, finishedAt: true, createdAt: true,
  steps: { orderBy: { position: 'asc' }, select: { id: true, position: true, requestId: true, name: true, method: true, status: true, httpStatus: true, responseTimeMs: true, errorCode: true, assertions: true, executionId: true, startedAt: true, finishedAt: true } } };

async function ensureRequests(userId, steps, tx = prisma) {
  const ids = steps.map(x => x.requestId);
  if (!ids.length || ids.length > MAX_STEPS || new Set(ids).size !== ids.length) throw new HttpError(400, 'INVALID_STEPS', 'Cần từ 1 đến 30 API khác nhau.');
  const list = await tx.apiRequest.findMany({ where: { id: { in: ids }, project: { is: { workspace: { is: { ownerId: userId } } } } }, select: { id: true, name: true, method: true, updatedAt: true } });
  if (list.length !== ids.length) throw new HttpError(404, 'REQUEST_NOT_FOUND', 'Một số API không thuộc tài khoản hoặc đã bị xóa.');
  return new Map(list.map(x => [x.id, x]));
}
export async function listCollections(userId, { search = '', page = 1, limit = 20, runState = 'ALL' } = {}) {
  const where = { ...owns(userId), ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}), ...(runState === 'HAS_RUNS' ? { runs: { some: {} } } : runState === 'NEVER_RUN' ? { runs: { none: {} } } : {}) };
  const [items, total] = await Promise.all([
    prisma.testCollection.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit, select: { ...selectCollection, _count: { select: { runs: true } } } }),
    prisma.testCollection.count({ where }),
  ]);
  return { items, total, page, limit };
}
export async function getCollection(userId, id) {
  const item = await prisma.testCollection.findFirst({ where: { id, ...owns(userId) }, select: selectCollection });
  if (!item) throw notFound();
  const ids = item.steps.map(step => step.requestId);
  const requests = await prisma.apiRequest.findMany({ where: { id: { in: ids }, project: { is: { workspace: { is: { ownerId: userId } } } } }, select: { id: true, name: true, method: true } });
  const names = new Map(requests.map(request => [request.id, request]));
  return { ...item, steps: item.steps.map(step => ({ ...step, name: names.get(step.requestId)?.name ?? 'API đã bị xóa', method: names.get(step.requestId)?.method ?? null })) };
}
export async function createCollection(userId, data) {
  await ensureRequests(userId, data.steps);
  return prisma.$transaction(async tx => {
    const count = await tx.testCollection.count({ where: owns(userId) });
    if (count >= MAX_COLLECTIONS) throw new HttpError(409, 'COLLECTION_LIMIT', 'Đã đạt giới hạn 100 Collection.');
    return tx.testCollection.create({ data: { userId, name: data.name, description: data.description ?? '', stopOnFailure: data.stopOnFailure ?? false,
      steps: { create: data.steps.map((s, i) => ({ requestId: s.requestId, position: i, extractRules: s.extractRules ?? [], urlTemplate: s.urlTemplate || null })) } }, select: selectCollection });
  });
}
export async function updateCollection(userId, id, data) {
  await getCollection(userId, id);
  // Changing the step list during execution would make the displayed collection diverge.
  const active = await prisma.testRun.count({ where: { collectionId: id, userId, status: { in: ['PENDING', 'RUNNING'] } } });
  if (active) throw new HttpError(409, 'RUN_ACTIVE', 'Không sửa Collection khi đang chạy.');
  if (data.steps) await ensureRequests(userId, data.steps);
  return prisma.$transaction(async tx => {
    const updated = await tx.testCollection.updateMany({ where: { id, userId }, data: { ...(data.name !== undefined ? { name: data.name } : {}), ...(data.description !== undefined ? { description: data.description } : {}), ...(data.stopOnFailure !== undefined ? { stopOnFailure: data.stopOnFailure } : {}) } });
    if (!updated.count) throw notFound();
    if (data.steps) {
      await tx.testCollectionStep.deleteMany({ where: { collectionId: id } });
      await tx.testCollectionStep.createMany({ data: data.steps.map((s, i) => ({ collectionId: id, requestId: s.requestId, position: i, extractRules: s.extractRules ?? [], urlTemplate: s.urlTemplate || null })) });
    }
    return tx.testCollection.findUnique({ where: { id }, select: selectCollection });
  });
}
export async function deleteCollection(userId, id) {
  try {
    return await prisma.$transaction(async tx => {
      const active = await tx.testRun.count({ where: { collectionId: id, userId, status: { in: ['PENDING', 'RUNNING'] } } });
      if (active) throw new HttpError(409, 'RUN_ACTIVE', 'Không thể xóa Collection khi đang chạy.');
      // Deletion intentionally also removes run history; the UI asks for confirmation.
      const deleted = await tx.testCollection.deleteMany({ where: { id, userId } });
      if (!deleted.count) throw notFound();
      return { deleted: true };
    }, { isolationLevel: 'Serializable' });
  } catch (error) {
    if (error?.code === 'P2034') throw new HttpError(409, 'COLLECTION_BUSY', 'Collection vừa được thay đổi. Hãy thử lại.');
    throw error;
  }
}
export async function createRun(userId, collectionId, environmentId = null) {
  if (environmentId) {
    const env = await prisma.apiEnvironment.findFirst({ where: { id: environmentId, userId }, select: { id: true } });
    if (!env) throw new HttpError(404, 'ENVIRONMENT_NOT_FOUND', 'Không tìm thấy môi trường.');
  }
  const collection = await getCollection(userId, collectionId);
  if (!collection.steps.length) throw new HttpError(400, 'EMPTY_COLLECTION', 'Collection chưa có bước kiểm thử.');
  const refs = await ensureRequests(userId, collection.steps);
  const active = await prisma.testRun.count({ where: { userId, status: { in: ['PENDING', 'RUNNING'] } } });
  if (active) throw new HttpError(409, 'RUN_ALREADY_ACTIVE', 'Tài khoản đang có lượt kiểm thử chưa hoàn tất.');
  const count = await prisma.testRun.count({ where: { collectionId } });
  if (count >= MAX_RUNS_PER_COLLECTION) throw new HttpError(409, 'RUN_HISTORY_LIMIT', 'Lịch sử đã đạt giới hạn 200 lần. Hãy xuất báo cáo rồi xóa Collection cũ nếu cần.');
  let run;
  try {
    // Unique activeRunUserId enforced by PostgreSQL: concurrent requests cannot launch
    // a second active run for the same user, even across backend processes.
    run = await prisma.testRun.create({ data: { collectionId, userId, environmentId, activeRunUserId: userId, stopOnFailure: collection.stopOnFailure,
      steps: { create: collection.steps.map((s, i) => ({ position: i, requestId: s.requestId, requestUpdatedAt: refs.get(s.requestId).updatedAt, extractRules: s.extractRules ?? [], urlTemplate: s.urlTemplate || null, name: refs.get(s.requestId).name, method: refs.get(s.requestId).method })) } }, select: selectRun });
  } catch (error) {
    if (error?.code === 'P2002') throw new HttpError(409, 'RUN_ALREADY_ACTIVE', 'Tài khoản đã có lượt kiểm thử đang chờ hoặc chạy.');
    throw error;
  }
  enqueueTestRun(run.id);
  return run;
}
export async function listRuns(userId, collectionId, { page = 1, limit = 20 } = {}) {
  await getCollection(userId, collectionId);
  const where = { collectionId, userId };
  const [items, total] = await Promise.all([prisma.testRun.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit, select: { id: true, status: true, createdAt: true, startedAt: true, finishedAt: true, steps: { select: { status: true } } } }), prisma.testRun.count({ where })]);
  return { items: items.map(r => ({ ...r, summary: summarizeSteps(r.steps), steps: undefined })), total, page, limit };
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
  const queued = await prisma.testRun.updateMany({ where: { id: runId, userId, status: 'PENDING' },
    data: { status: 'CANCELLED', cancelRequested: true, activeRunUserId: null, finishedAt: new Date() } });
  if (queued.count) {
    await prisma.testRunStep.updateMany({ where: { runId, status: 'PENDING' }, data: { status: 'CANCELLED', finishedAt: new Date() } });
  } else {
    await prisma.testRun.updateMany({ where: { id: runId, userId, status: 'RUNNING' }, data: { cancelRequested: true } });
  }
  return getRun(userId, runId);
}

export async function compareTwoRuns(userId, leftId, rightId) {
  const [a, b] = await Promise.all([getRun(userId, leftId), getRun(userId, rightId)]);
  if (a.collectionId !== b.collectionId) throw new HttpError(400, 'DIFFERENT_COLLECTIONS', 'Chỉ so sánh hai lần chạy của cùng Collection.');
  return compareRuns(a, b);
}
