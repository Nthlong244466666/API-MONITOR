// API_MONITOR_V45_SCENARIO_SERVICE. Reuses TestCollection & TestRun; no second HTTP executor.
import { projectOwnerScope } from '../lib/ownershipScopes.js';
import { geminiFetch } from '../lib/geminiClient.js';
import { randomUUID } from 'node:crypto';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../utils/HttpError.js';
import { encryptVariable, decryptVariable, encryptionReady } from './environmentCrypto.js';
import { createRun, cancelRun } from './testingCollection.service.js';
import { validateWorkflowMethod } from './workflowPolicy.js';
import {
  normalizeRows,
  normalizeSteps,
  classifyScenarioSteps,
  baselineDiff,
  flakyCandidates,
  signature,
  stepSnapshot,
} from '../lib/scenarioRules.js';
const err = (status, code, msg) => new HttpError(status, code, msg);
const notFound = () =>
  err(404, 'SCENARIO_NOT_FOUND', 'Không tìm thấy Scenario hoặc không có quyền truy cập.');
const RUNNING = ['PENDING', 'RUNNING'];
const FINAL = ['PASSED', 'FAILED', 'CANCELLED'];
const safeStep = {
  id: true,
  position: true,
  requestId: true,
  extractRules: true,
  urlTemplate: true,
  workflowPolicy: true,
};
const safeScenario = {
  id: true,
  userId: true,
  projectId: true,
  collectionId: true,
  name: true,
  description: true,
  stepsMeta: true,
  rowCount: true,
  baselineId: true,
  createdAt: true,
  updatedAt: true,
};
const safeRun = {
  id: true,
  scenarioId: true,
  status: true,
  rowCount: true,
  environmentId: true,
  createdAt: true,
  finishedAt: true,
  snapshot: true,
  iterationCount: true,
  cancelRequested: true,
};
function ensureEncrypted() {
  if (!encryptionReady())
    throw err(
      424,
      'ENV_ENCRYPTION_REQUIRED',
      'Cần ENVIRONMENT_ENCRYPTION_KEY để lưu bộ dữ liệu kiểm thử an toàn.',
    );
}
function cipherRows(rows) {
  const normalized = normalizeRows(rows);
  if (Array.isArray(rows) && rows.length === 0) return '';
  ensureEncrypted();
  return encryptVariable(JSON.stringify(normalized));
}
function decodeRows(cipher) {
  if (cipher === '') return [{}];
  try {
    return normalizeRows(JSON.parse(decryptVariable(cipher)));
  } catch {
    throw err(
      424,
      'DATASET_UNAVAILABLE',
      'Không giải mã được dữ liệu thử nghiệm; kiểm tra khóa mã hóa Environment.',
    );
  }
}
function cleanSteps(steps) {
  let normalized;
  try {
    normalized = normalizeSteps(steps);
  } catch (e) {
    throw err(400, 'INVALID_SCENARIO', e.message);
  }
  return normalized.map((s) => {
    if (
      s.workflowPolicy !== null &&
      s.workflowPolicy !== undefined &&
      JSON.stringify(s.workflowPolicy).length > 2500
    )
      throw err(400, 'WORKFLOW_TOO_LARGE', 'Workflow Policy quá dài.');
    return {
      ...s,
      workflowPolicy: s.workflowPolicy
        ? {
            ...s.workflowPolicy,
            onFailure: 'CONTINUE',
            condition: s.workflowPolicy.condition ? { ...s.workflowPolicy.condition, onFalse: 'SKIP' } : null,
          }
        : { onFailure: 'CONTINUE' },
    };
  });
}
async function ownScenario(userId, id) {
  const s = await prisma.testScenario.findFirst({
    where: { id, userId },
    select: {
      ...safeScenario,
      datasetCipher: true,
      collection: { select: { steps: { orderBy: { position: 'asc' }, select: safeStep } } },
    },
  });
  if (!s) throw notFound();
  return s;
}
async function validateScenarioInput(userId, projectId, steps, checkPolicy = true) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, ...projectOwnerScope(userId) },
    select: { id: true },
  });
  if (!project) throw notFound();
  const ids = [...new Set(steps.map((s) => s.requestId).filter(Boolean))];
  const requests = await prisma.apiRequest.findMany({
    where: { id: { in: ids }, projectId },
    select: { id: true, method: true },
  });
  if (requests.length !== ids.length)
    throw err(404, 'REQUEST_NOT_FOUND', 'Một số Request không thuộc Project đã chọn.');
  const methods = new Map(requests.map((r) => [r.id, r.method]));
  if (checkPolicy)
    for (const step of steps) {
      try {
        validateWorkflowMethod(methods.get(step.requestId), step.workflowPolicy);
      } catch {
        throw err(
          400,
          'INVALID_WORKFLOW_POLICY',
          'Workflow Policy không hợp lệ hoặc yêu cầu xác nhận Retry cho Request thay đổi dữ liệu.',
        );
      }
    }
}
async function prepareSteps(userId, projectId, inputSteps) {
  const classified = classifyScenarioSteps(inputSteps);
  if (classified.runnable) {
    const steps = cleanSteps(classified.steps);
    await validateScenarioInput(userId, projectId, steps);
    return { steps, stepsMeta: steps.map((s) => ({ phase: s.phase })), isDraft: false };
  }
  // Drafts may include unselected Requests and unfinished extraction rules, but never execute.
  // Referenced IDs must still belong to the selected Project; policies remain inert.
  await validateScenarioInput(userId, projectId, classified.steps, false);
  for (const s of classified.steps) {
    if (s.workflowPolicy !== null && s.workflowPolicy !== undefined) {
      let size;
      try {
        size = JSON.stringify(s.workflowPolicy)?.length ?? 0;
      } catch {
        throw err(400, 'INVALID_WORKFLOW_POLICY', 'Cấu hình bước không hợp lệ.');
      }
      if (size > 2500) throw err(400, 'WORKFLOW_TOO_LARGE', 'Workflow Policy quá dài.');
    }
  }
  return { steps: [], stepsMeta: { draftVersion: 1, steps: classified.steps }, isDraft: true };
}
function stepDb(s, i) {
  return {
    requestId: s.requestId,
    position: i,
    extractRules: s.extractRules,
    urlTemplate: s.urlTemplate,
    workflowPolicy: s.workflowPolicy,
  };
}
const asPublic = (s) => {
  const isDraft = !Array.isArray(s.stepsMeta) || s.stepsMeta.length === 0;
  const steps = isDraft
    ? s.stepsMeta?.draftVersion === 1 && Array.isArray(s.stepsMeta.steps)
      ? s.stepsMeta.steps
      : []
    : (s.collection?.steps ?? []).map((x, i) => ({ ...x, phase: s.stepsMeta?.[i]?.phase || 'TEST' }));
  return {
    ...Object.fromEntries(Object.entries(s).filter(([k]) => !['datasetCipher', 'collection'].includes(k))),
    steps,
    isDraft,
    dataRows: decodeRows(s.datasetCipher),
  };
};
export async function listScenarios(userId, projectId) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, ...projectOwnerScope(userId) },
    select: { id: true },
  });
  if (!project) throw notFound();
  return prisma.testScenario.findMany({
    where: { userId, projectId },
    orderBy: { updatedAt: 'desc' },
    select: { ...safeScenario, _count: { select: { runs: true } } },
    take: 50,
  });
}
export async function getScenario(userId, id) {
  return asPublic(await ownScenario(userId, id));
}
export async function createScenario(userId, input) {
  const { steps, stepsMeta } = await prepareSteps(userId, input.projectId, input.steps);
  let cipher;
  try {
    cipher = cipherRows(input.dataRows ?? []);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw err(400, 'INVALID_DATASET', e.message);
  }
  const count = await prisma.testScenario.count({ where: { userId } });
  if (count >= 50) throw err(409, 'SCENARIO_LIMIT', 'Đã đạt 50 Scenario.');
  const id = randomUUID();
  const collectionId = randomUUID();
  await prisma.$transaction(async (tx) => {
    await tx.testCollection.create({
      data: {
        id: collectionId,
        userId,
        name: `[Scenario] ${input.name}`,
        description: 'Collection được quản lý bởi Test Scenario v4.5',
        stopOnFailure: false,
        ...(steps.length ? { steps: { create: steps.map(stepDb) } } : {}),
      },
    });
    await tx.testScenario.create({
      data: {
        id,
        userId,
        projectId: input.projectId,
        collectionId,
        name: input.name,
        description: input.description || '',
        stepsMeta,
        datasetCipher: cipher,
        rowCount: normalizeRows(input.dataRows ?? []).length,
      },
    });
  });
  return getScenario(userId, id);
}
export async function updateScenario(userId, id, input) {
  const existing = await ownScenario(userId, id);
  const active = await prisma.testScenarioRun.count({ where: { scenarioId: id, status: { in: RUNNING } } });
  if (active) throw err(409, 'SCENARIO_ACTIVE', 'Không sửa Scenario khi đang chạy.');
  let prepared = null;
  let cipher;
  if (input.steps !== undefined) prepared = await prepareSteps(userId, existing.projectId, input.steps);
  if (input.dataRows !== undefined) {
    try {
      cipher = cipherRows(input.dataRows);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw err(400, 'INVALID_DATASET', e.message);
    }
  }
  await prisma.$transaction(async (tx) => {
    await tx.testScenario.updateMany({
      where: { id, userId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(cipher !== undefined
          ? { datasetCipher: cipher, rowCount: normalizeRows(input.dataRows).length }
          : {}),
        ...(prepared ? { stepsMeta: prepared.stepsMeta, baselineId: null } : {}),
      },
    });
    if (prepared) {
      await tx.testCollectionStep.deleteMany({ where: { collectionId: existing.collectionId } });
      if (prepared.steps.length)
        await tx.testCollectionStep.createMany({
          data: prepared.steps.map((s, i) => ({ ...stepDb(s, i), collectionId: existing.collectionId })),
        });
    }
    if (input.name !== undefined)
      await tx.testCollection.update({
        where: { id: existing.collectionId },
        data: { name: `[Scenario] ${input.name}` },
      });
  });
  return getScenario(userId, id);
}
export async function deleteScenario(userId, id) {
  const s = await ownScenario(userId, id);
  const active = await prisma.testScenarioRun.count({ where: { scenarioId: id, status: { in: RUNNING } } });
  if (active) throw err(409, 'SCENARIO_ACTIVE', 'Hủy lượt chạy trước khi xóa Scenario.');
  await prisma.$transaction(async (tx) => {
    await tx.testScenario.deleteMany({ where: { id, userId } });
    await tx.testCollection.deleteMany({ where: { id: s.collectionId, userId } });
  });
  return { deleted: true };
}
export async function startScenario(userId, id, environmentId = null) {
  const s = await ownScenario(userId, id);
  if (!Array.isArray(s.stepsMeta) || s.collection.steps.length === 0)
    throw err(
      409,
      'SCENARIO_DRAFT',
      'Scenario đang là bản nháp. Hoàn thiện bước TEST và lưu trước khi chạy.',
    );
  ensureEncrypted();
  const data = decodeRows(s.datasetCipher);
  if (environmentId) {
    const env = await prisma.apiEnvironment.findFirst({
      where: { id: environmentId, userId },
      select: { id: true },
    });
    if (!env) throw err(404, 'ENVIRONMENT_NOT_FOUND', 'Environment không thuộc tài khoản.');
  }
  const current = await prisma.testScenarioRun.count({ where: { userId, status: { in: RUNNING } } });
  if (current) throw err(409, 'SCENARIO_ALREADY_ACTIVE', 'Tài khoản đang có Scenario chạy.');
  const history = await prisma.testRun.count({ where: { collectionId: s.collectionId } });
  if (history + data.length > 200)
    throw err(
      409,
      'RUN_HISTORY_LIMIT',
      'Collection đã gần giới hạn 200 Test Runs. Xuất báo cáo và tạo Scenario mới để tiếp tục.',
    );
  const batches = await prisma.testScenarioRun.count({ where: { scenarioId: id } });
  if (batches >= 30)
    throw err(
      409,
      'SCENARIO_RUN_HISTORY_LIMIT',
      'Đã có 30 lượt chạy Scenario. Xuất báo cáo và tạo Scenario mới để tiếp tục.',
    );
  const batchId = randomUUID();
  const revisions = await prisma.apiRequest.findMany({
    where: { id: { in: [...new Set(s.collection.steps.map((x) => x.requestId))] }, projectId: s.projectId },
    select: { id: true, updatedAt: true },
  });
  const revisionMap = Object.fromEntries(revisions.map((x) => [x.id, x.updatedAt.toISOString()]));
  const definitionSignature = signature(
    s.collection.steps.map((x, i) => ({
      requestId: x.requestId,
      requestRevision: revisionMap[x.requestId] ?? 'MISSING',
      phase: s.stepsMeta[i]?.phase,
      urlTemplate: x.urlTemplate,
      extractRules: x.extractRules,
      workflowPolicy: x.workflowPolicy,
    })),
  );
  const datasetSignature = signature(
    { rows: data, environmentId: environmentId ?? null },
    Buffer.from(process.env.ENVIRONMENT_ENCRYPTION_KEY, 'base64'),
  );
  try {
    await prisma.testScenarioRun.create({
      data: {
        id: batchId,
        userId,
        scenarioId: id,
        environmentId,
        status: 'PENDING',
        activeUserId: userId,
        datasetCipher: s.datasetCipher,
        rowCount: data.length,
        iterationCount: 0,
        definitionSignature,
        datasetSignature,
        iterations: { create: data.map((_, i) => ({ rowIndex: i, status: 'PENDING' })) },
      },
    });
  } catch (e) {
    if (e?.code === 'P2002') throw err(409, 'SCENARIO_ALREADY_ACTIVE', 'Tài khoản đã có Scenario đang chạy.');
    throw e;
  }
  return getScenarioRun(userId, batchId);
}
export async function getScenarioRun(userId, id) {
  const run = await prisma.testScenarioRun.findFirst({
    where: { id, userId },
    select: {
      ...safeRun,
      definitionSignature: true,
      datasetSignature: true,
      scenario: { select: { baselineId: true, name: true } },
      iterations: {
        orderBy: { rowIndex: 'asc' },
        select: { id: true, rowIndex: true, status: true, testRunId: true, errorCode: true },
      },
    },
  });
  if (!run) throw notFound();
  const baseline = run.scenario.baselineId
    ? await prisma.testScenarioRun.findFirst({
        where: { id: run.scenario.baselineId, userId, scenarioId: run.scenarioId },
        select: { snapshot: true },
      })
    : null;
  const comparison = run.snapshot ? baselineDiff(baseline?.snapshot, run.snapshot) : null;
  return { ...run, scenarioName: run.scenario.name, scenario: undefined, comparison };
}
export async function listScenarioRuns(userId, id) {
  await ownScenario(userId, id);
  return prisma.testScenarioRun
    .findMany({
      where: { userId, scenarioId: id },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, status: true, rowCount: true, createdAt: true, finishedAt: true, snapshot: true },
    })
    .then((xs) =>
      xs.map((x) => ({
        id: x.id,
        status: x.status,
        rowCount: x.rowCount,
        createdAt: x.createdAt,
        finishedAt: x.finishedAt,
        passed: x.snapshot?.steps?.filter((s) => s.status === 'PASSED').length ?? null,
        failed: x.snapshot?.steps?.filter((s) => s.status === 'FAILED').length ?? null,
      })),
    );
}
export async function cancelScenario(userId, id) {
  const run = await prisma.testScenarioRun.findFirst({
    where: { id, userId },
    select: {
      id: true,
      status: true,
      iterations: { where: { status: 'RUNNING' }, select: { testRunId: true } },
    },
  });
  if (!run) throw notFound();
  if (FINAL.includes(run.status)) return getScenarioRun(userId, id);
  await prisma.testScenarioRun.updateMany({
    where: { id, userId, status: { in: RUNNING } },
    data: { cancelRequested: true },
  });
  for (const iteration of run.iterations)
    if (iteration.testRunId) await cancelRun(userId, iteration.testRunId);
  return getScenarioRun(userId, id);
}
export async function setBaseline(userId, scenarioId, runId) {
  const r = await prisma.testScenarioRun.findFirst({
    where: { id: runId, scenarioId, userId },
    select: { id: true, status: true, snapshot: true },
  });
  if (!r) throw notFound();
  if (!['PASSED', 'FAILED'].includes(r.status) || !r.snapshot)
    throw err(409, 'BASELINE_INCOMPLETE', 'Chỉ dùng lượt chạy đã hoàn tất làm Baseline.');
  await prisma.testScenario.updateMany({ where: { id: scenarioId, userId }, data: { baselineId: runId } });
  return { baselineId: runId };
}
export async function scenarioAnalysis(userId, id) {
  const scenario = await ownScenario(userId, id);
  const runs = await prisma.testScenarioRun.findMany({
    where: { scenarioId: id, userId, status: { in: ['PASSED', 'FAILED'] } },
    take: 20,
    orderBy: { createdAt: 'desc' },
    select: { status: true, snapshot: true },
  });
  const steps = scenario.collection.steps;
  const requestIds = [...new Set(steps.map((s) => s.requestId))];
  const [allRequests, actualSteps] = await Promise.all([
    prisma.apiRequest.count({ where: { projectId: scenario.projectId } }),
    prisma.testRunStep.findMany({
      where: { run: { collectionId: scenario.collectionId }, status: { in: ['PASSED', 'FAILED'] } },
      select: { requestId: true },
    }),
  ]);
  const executedIds = [...new Set(actualSteps.map((x) => x.requestId))].filter((x) => requestIds.includes(x));
  const bindings = executedIds.length
    ? await prisma.apiContractBinding.findMany({
        where: { requestId: { in: executedIds }, isEnabled: true },
        distinct: ['requestId'],
        select: { requestId: true },
      })
    : [];
  return {
    scenarioId: id,
    coverage: {
      projectRequests: allRequests,
      coveredRequests: executedIds.length,
      percent: allRequests ? Math.round((executedIds.length * 100) / allRequests) : 0,
      contractBoundRequests: bindings.length,
      executedSteps: actualSteps.length,
      kind: 'SCENARIO_REQUEST_COVERAGE_NOT_CODE_COVERAGE',
    },
    flaky: flakyCandidates(runs),
    recentRuns: runs.length,
  };
}
export async function exportScenarioReport(userId, id) {
  const s = await ownScenario(userId, id),
    runs = await listScenarioRuns(userId, id),
    analysis = await scenarioAnalysis(userId, id);
  return {
    format: 'api-monitor-v45',
    name: s.name,
    scenarioId: id,
    generatedAt: new Date().toISOString(),
    analysis,
    runs,
  };
}
let doing = false;
export async function processScenarioQueue() {
  if (doing) return;
  doing = true;
  try {
    const batches = await prisma.testScenarioRun.findMany({
      where: { status: { in: RUNNING } },
      orderBy: { createdAt: 'asc' },
      take: 12,
      select: {
        id: true,
        scenarioId: true,
        userId: true,
        status: true,
        environmentId: true,
        definitionSignature: true,
        datasetSignature: true,
        datasetCipher: true,
        rowCount: true,
        cancelRequested: true,
        scenario: { select: { collectionId: true, stepsMeta: true } },
      },
    });
    for (const batch of batches) {
      try {
        const iterations = await prisma.testScenarioIteration.findMany({
          where: { scenarioRunId: batch.id },
          orderBy: { rowIndex: 'asc' },
          select: { id: true, rowIndex: true, status: true, testRunId: true, updatedAt: true },
        });
        const starting = iterations.find((x) => x.status === 'STARTING');
        if (starting) {
          if (Date.now() - new Date(starting.updatedAt).getTime() > 60000)
            await prisma.testScenarioIteration.updateMany({
              where: { id: starting.id, status: 'STARTING' },
              data: { status: 'FAILED', errorCode: 'WORKER_INTERRUPTED' },
            });
          continue;
        }
        const live = iterations.find((x) => x.status === 'RUNNING');
        if (live) {
          const underlying = await prisma.testRun.findUnique({
            where: { id: live.testRunId },
            select: {
              id: true,
              status: true,
              steps: {
                orderBy: { position: 'asc' },
                select: {
                  position: true,
                  requestId: true,
                  status: true,
                  errorCode: true,
                  httpStatus: true,
                  responseTimeMs: true,
                },
              },
            },
          });
          if (!underlying || FINAL.includes(underlying.status)) {
            await prisma.testScenarioIteration.updateMany({
              where: { id: live.id, status: 'RUNNING' },
              data: {
                status: underlying?.status ?? 'FAILED',
                errorCode: underlying ? null : 'RUN_NOT_FOUND',
              },
            });
          }
          continue;
        }
        if (batch.cancelRequested) {
          await prisma.testScenarioIteration.updateMany({
            where: { scenarioRunId: batch.id, status: 'PENDING' },
            data: { status: 'CANCELLED' },
          });
        } else {
          const next = iterations.find((x) => x.status === 'PENDING');
          if (next) {
            const claimed = await prisma.testScenarioIteration.updateMany({
              where: { id: next.id, status: 'PENDING' },
              data: { status: 'STARTING' },
            });
            if (!claimed.count) continue;
            try {
              const rows = decodeRows(batch.datasetCipher);
              const cipher = encryptVariable(JSON.stringify(rows[next.rowIndex]));
              const started = await createRun(
                batch.userId,
                batch.scenario.collectionId,
                batch.environmentId,
                cipher,
                true,
                next.id,
              );
              await prisma.testScenarioRun.updateMany({
                where: { id: batch.id, status: 'PENDING' },
                data: { status: 'RUNNING' },
              });
            } catch (e) {
              if (e?.code === 'RUN_ALREADY_ACTIVE')
                await prisma.testScenarioIteration.updateMany({
                  where: { id: next.id, status: 'STARTING' },
                  data: { status: 'PENDING' },
                });
              else
                await prisma.testScenarioIteration.updateMany({
                  where: { id: next.id, status: 'STARTING' },
                  data: {
                    status: 'FAILED',
                    errorCode: ['DATASET_UNAVAILABLE', 'ENV_ENCRYPTION_REQUIRED'].includes(e?.code)
                      ? e.code
                      : 'SCENARIO_START_ERROR',
                  },
                });
            }
            continue;
          }
        }
        const resultRows = await prisma.testScenarioIteration.findMany({
          where: { scenarioRunId: batch.id },
          orderBy: { rowIndex: 'asc' },
          select: { rowIndex: true, status: true, testRunId: true },
        });
        if (resultRows.some((x) => ['PENDING', 'STARTING', 'RUNNING'].includes(x.status))) continue;
        const completed = await prisma.testRun.findMany({
          where: { id: { in: resultRows.map((x) => x.testRunId).filter(Boolean) } },
          select: {
            id: true,
            steps: {
              orderBy: { position: 'asc' },
              select: {
                position: true,
                requestId: true,
                status: true,
                errorCode: true,
                httpStatus: true,
                responseTimeMs: true,
              },
            },
          },
        });
        const byId = new Map(completed.map((x) => [x.id, x]));
        const snap = {
          definitionSignature: batch.definitionSignature,
          datasetSignature: batch.datasetSignature,
          steps: resultRows.flatMap((x) =>
            stepSnapshot(
              byId.get(x.testRunId),
              batch.scenario.stepsMeta.map((m) => m.phase),
            ).map((y) => ({
              ...y,
              row: x.rowIndex,
              ...(y.phase === 'TEST' && y.status === 'SKIPPED'
                ? { status: 'FAILED', errorCode: 'TEST_NOT_EXECUTED' }
                : {}),
            })),
          ),
        };
        const noTestRows = resultRows
          .filter(
            (x) =>
              !snap.steps.some((y) => y.row === x.rowIndex && y.phase === 'TEST' && y.status === 'PASSED'),
          )
          .map((x) => x.rowIndex);
        if (noTestRows.length) snap.noTestRows = noTestRows;
        const failed =
          resultRows.some((x) => x.status === 'FAILED') ||
          snap.steps.some((x) => x.status === 'FAILED') ||
          Boolean(noTestRows.length);
        const status =
          batch.cancelRequested || resultRows.some((x) => x.status === 'CANCELLED')
            ? 'CANCELLED'
            : failed
              ? 'FAILED'
              : 'PASSED';
        await prisma.testScenarioRun.updateMany({
          where: { id: batch.id, status: { in: RUNNING } },
          data: {
            status,
            activeUserId: null,
            finishedAt: new Date(),
            datasetCipher: null,
            snapshot: snap,
            iterationCount: resultRows.length,
          },
        });
      } catch (error) {
        console.error('[SCENARIO TICK]', error?.code ?? 'UNEXPECTED');
      }
    }
  } finally {
    doing = false;
  }
}
const lastAiUse = new Map();
export async function generateScenarioAi(userId, projectId, description) {
  if (typeof description !== 'string' || description.trim().length < 10 || description.length > 600)
    throw err(400, 'INVALID_PROMPT', 'Nhập mô tả từ 10 đến 600 ký tự.');
  if (/(?:bearer\s+\S+|password\s*[:=]|token\s*[:=]|api.?key\s*[:=]|sk-[\w-]{12,})/i.test(description))
    throw err(400, 'SENSITIVE_INPUT', 'Không nhập token, API key hoặc mật khẩu.');
  const project = await prisma.project.findFirst({
    where: { id: projectId, ...projectOwnerScope(userId) },
    select: { id: true },
  });
  if (!project) throw notFound();
  const requests = await prisma.apiRequest.findMany({
    where: { projectId },
    select: { id: true, name: true, method: true },
    take: 30,
    orderBy: { createdAt: 'asc' },
  });
  if (!requests.length) throw err(400, 'NO_REQUESTS', 'Project chưa có API Requests.');
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw err(424, 'AI_NOT_CONFIGURED', 'Chưa cấu hình AI. Có thể tạo Scenario thủ công.');
  const now = Date.now(),
    last = lastAiUse.get(userId) || 0;
  if (now - last < 20000) throw err(429, 'AI_COOLDOWN', 'Vui lòng thử lại sau ít nhất 20 giây.');
  if (lastAiUse.size > 1000) for (const [k, t] of lastAiUse) if (now - t > 120000) lastAiUse.delete(k);
  lastAiUse.set(userId, now);
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
  if (!/^[A-Za-z0-9][\w.-]{0,99}$/.test(model))
    throw err(424, 'AI_NOT_CONFIGURED', 'Tên model không hợp lệ.');
  const methods = requests.map((x, i) => ({ index: i, method: x.method }));
  let answer;
  try {
    answer = await geminiFetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: 'Suggest ordered test scenario step phases from anonymous HTTP methods only. Respond JSON object {steps:[{index:integer,phase:"SETUP"|"TEST"|"TEARDOWN"}]}. 1 to 15 steps, at least one TEST. Prefer cleanup as TEARDOWN. Do not invent URLs, names, credentials, request bodies, assertions, or secret values. No code.',
              },
            ],
          },
          contents: [{ parts: [{ text: JSON.stringify({ methods, description }) }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 850 },
        }),
        signal: AbortSignal.timeout(25000),
      },
    );
  } catch {
    throw err(424, 'AI_UNAVAILABLE', 'Không kết nối được AI.');
  }
  if (!answer.ok) throw err(424, 'AI_UNAVAILABLE', 'AI chưa khả dụng hoặc hết quota.');
  let data;
  try {
    const obj = await answer.json();
    data = JSON.parse(
      obj.candidates?.[0]?.content?.parts
        ?.filter((p) => typeof p.text === 'string')
        .map((p) => p.text)
        .join('') ?? '{}',
    );
  } catch {
    throw err(424, 'AI_INVALID', 'AI trả về cấu trúc không hợp lệ.');
  }
  const raw = Array.isArray(data.steps) ? data.steps : [];
  if (
    raw.length < 1 ||
    raw.length > 15 ||
    raw.some((x) => !Number.isInteger(x.index) || x.index < 0 || x.index >= requests.length)
  )
    throw err(424, 'AI_INVALID', 'AI đề xuất chỉ số API không hợp lệ.');
  let steps;
  try {
    steps = normalizeSteps(raw.map((x) => ({ requestId: requests[x.index].id, phase: x.phase })));
  } catch {
    throw err(424, 'AI_INVALID', 'Thứ tự bước do AI đề xuất không hợp lệ.');
  }
  return {
    steps: steps.map((s) => {
      const request = requests.find((r) => r.id === s.requestId);
      return { ...s, requestName: request?.name || '', method: request?.method || '' };
    }),
    note: 'AI chỉ đề xuất thứ tự các Request. Xem trước, chọn bước rồi áp dụng thủ công, chưa lưu hay chạy API.',
  };
}
export async function scenariosSummary(userId) {
  const [total, runs, failed, recent] = await Promise.all([
    prisma.testScenario.count({ where: { userId } }),
    prisma.testScenarioRun.count({ where: { userId, status: { in: ['PASSED', 'FAILED'] } } }),
    prisma.testScenarioRun.count({ where: { userId, status: 'FAILED' } }),
    prisma.testScenarioRun.findMany({
      where: { userId, status: { in: ['PASSED', 'FAILED', 'CANCELLED'] } },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, status: true, createdAt: true, scenario: { select: { name: true } } },
    }),
  ]);
  return {
    totalScenarios: total,
    completedRuns: runs,
    failedRuns: failed,
    passedRuns: runs - failed,
    recent: recent.map((x) => ({
      id: x.id,
      status: x.status,
      createdAt: x.createdAt,
      name: x.scenario.name,
    })),
  };
}
