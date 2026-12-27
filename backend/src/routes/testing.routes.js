import { Router } from 'express';
import { z } from 'zod';
import { patchSchemaWithoutDefaults } from '../lib/patchSchema.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { executionRateLimit } from '../middleware/executionLimit.middleware.js';
import { HttpError } from '../utils/HttpError.js';
import * as service from '../services/testingCollection.service.js';

const router = Router();
router.use(requireAuth);
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
const uuid = z.uuid();
const extraction = z
  .object({
    name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/),
    path: z
      .string()
      .max(256)
      .regex(/^[A-Za-z_$][\w$]*(?:\.(?:[A-Za-z_$][\w$]*|\d+))*$/),
  })
  .strict();
const condition = z
  .object({
    variable: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/),
    operator: z.enum(['EXISTS', 'NOT_EXISTS', 'EQ', 'NEQ', 'LT', 'LTE', 'GT', 'GTE']),
    value: z.string().max(120).default(''),
    onFalse: z.enum(['SKIP', 'STOP']).default('SKIP'),
  })
  .strict();
const retry = z
  .object({
    maxRetries: z.number().int().min(0).max(3).default(0),
    baseDelayMs: z.number().int().min(0).max(3000).default(400),
    retryOn: z
      .array(z.enum(['TIMEOUT', 'NETWORK', 'HTTP_5XX', 'HTTP_429', 'ASSERTION_FAILED']))
      .max(5)
      .refine((v) => new Set(v).size === v.length)
      .default(['TIMEOUT', 'NETWORK', 'HTTP_5XX', 'HTTP_429']),
    allowUnsafe: z.boolean().default(false),
  })
  .strict();
const workflowPolicy = z
  .object({
    condition: condition.nullable().default(null),
    delayMs: z.number().int().min(0).max(10000).default(0),
    retry: retry.default({}),
    onFailure: z.enum(['INHERIT', 'STOP', 'CONTINUE']).default('INHERIT'),
  })
  .strict();
const steps = z
  .array(
    z
      .object({
        requestId: uuid,
        extractRules: z.array(extraction).max(5).default([]),
        urlTemplate: z.string().max(2048).nullable().optional(),
        workflowPolicy: workflowPolicy.nullable().optional(),
      })
      .strict(),
  )
  .min(0)
  .max(30)
  .refine((v) => new Set(v.map((x) => x.requestId)).size === v.length, 'Không được trùng request.');
const create = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).default(''),
    stopOnFailure: z.boolean().default(false),
    steps,
  })
  .strict();
const patch = patchSchemaWithoutDefaults(create);
const listing = z
  .object({
    search: z.string().trim().max(100).default(''),
    runState: z.enum(['ALL', 'HAS_RUNS', 'NEVER_RUN']).default('ALL'),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
const runListing = listing.omit({ search: true, runState: true });
const ids = z
  .object({ left: uuid, right: uuid })
  .strict()
  .refine((x) => x.left !== x.right);
const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) {
    const first = result.error.issues[0];
    const p = first?.path || [];
    const index = p[0] === 'steps' && typeof p[1] === 'number' ? p[1] + 1 : null;
    let message = 'Dữ liệu gửi lên không hợp lệ.';
    if (index && p.includes('extractRules')) {
      if (p.includes('name'))
        message = `Bước ${index}: Tên biến trích xuất phải bắt đầu bằng chữ hoặc _, không có dấu cách.`;
      else if (p.includes('path'))
        message = `Bước ${index}: JSON Path không hợp lệ (ví dụ id hoặc data.token).`;
      else message = `Bước ${index}: Cần điền đủ tên biến và JSON Path.`;
    } else if (index && p.includes('urlTemplate'))
      message = `Bước ${index}: URL Template không hợp lệ hoặc quá dài.`;
    else if (p.includes('name')) message = 'Tên Collection cần từ 2 đến 120 ký tự.';
    throw new HttpError(400, 'INVALID_INPUT', message);
  }
  return result.data;
};
const wrap = (handler) => async (req, res) => res.json({ success: true, data: await handler(req) });
router.get(
  '/collections',
  wrap((req) => service.listCollections(req.user.id, parse(listing, req.query))),
);
router.post(
  '/collections',
  wrap((req) => service.createCollection(req.user.id, parse(create, req.body))),
);
router.get(
  '/collections/:id',
  wrap((req) => service.getCollection(req.user.id, parse(uuid, req.params.id))),
);
router.patch(
  '/collections/:id',
  wrap((req) => service.updateCollection(req.user.id, parse(uuid, req.params.id), parse(patch, req.body))),
);
router.delete(
  '/collections/:id',
  wrap((req) => service.deleteCollection(req.user.id, parse(uuid, req.params.id))),
);
router.post(
  '/collections/:id/runs',
  executionRateLimit,
  wrap((req) => {
    const body = parse(z.object({ environmentId: uuid.nullable().optional() }).strict(), req.body ?? {});
    return service.createRun(req.user.id, parse(uuid, req.params.id), body.environmentId ?? null);
  }),
);
router.get(
  '/collections/:id/runs',
  wrap((req) => service.listRuns(req.user.id, parse(uuid, req.params.id), parse(runListing, req.query))),
);
router.get(
  '/runs/:id',
  wrap((req) => service.getRun(req.user.id, parse(uuid, req.params.id))),
);
router.post(
  '/runs/:id/cancel',
  wrap((req) => service.cancelRun(req.user.id, parse(uuid, req.params.id))),
);
router.get('/runs/:id/report', async (req, res) => {
  const run = await service.getRun(req.user.id, parse(uuid, req.params.id));
  // Avoid secret leakage: report only public snapshots and sanitized results.
  const report = {
    version: '4.0',
    runId: run.id,
    collectionId: run.collectionId,
    status: run.status,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    summary: run.summary,
    steps: run.steps.map((s) => ({
      index: s.position + 1,
      name: s.name,
      method: s.method,
      status: s.status,
      httpStatus: s.httpStatus,
      responseTimeMs: s.responseTimeMs,
      errorCode: s.errorCode,
      assertions: s.assertions,
      attempts: s.attempts,
      retryLog: s.retryLog,
      skipReason: s.skipReason,
    })),
  };
  res.json({ success: true, data: report });
});
router.get(
  '/compare',
  wrap((req) => {
    const { left, right } = parse(ids, req.query);
    return service.compareTwoRuns(req.user.id, left, right);
  }),
);
export default router;
