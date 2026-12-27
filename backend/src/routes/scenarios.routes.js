// API_MONITOR_V45_SCENARIO_ROUTES - authenticated and bounded.
import { Router } from 'express';
import { z } from 'zod';
import { patchSchemaWithoutDefaults } from '../lib/patchSchema.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { executionRateLimit } from '../middleware/executionLimit.middleware.js';
import { HttpError } from '../utils/HttpError.js';
import * as s from '../services/scenarios.service.js';
const r = Router();
r.use(requireAuth);
r.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
const id = z.uuid();
const v = z.union([z.string().max(256), z.number().finite(), z.boolean()]);
const row = z.record(z.string().min(1).max(64), v);
const extraction = z.object({ name: z.string().max(64), path: z.string().max(256) }).strict();
const step = z
  .object({
    requestId: z.union([id, z.literal('')]),
    phase: z.enum(['SETUP', 'TEST', 'TEARDOWN']),
    urlTemplate: z.string().max(2048).nullable().optional(),
    extractRules: z.array(extraction).max(5).optional(),
    workflowPolicy: z.any().nullable().optional(),
  })
  .strict();
const base = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).default(''),
    steps: z.array(step).max(30),
    dataRows: z.array(row).max(20).default([]),
  })
  .strict();
const create = base.extend({ projectId: id });
const patch = patchSchemaWithoutDefaults(base);
const environment = z.object({ environmentId: id.nullable().optional() }).strict();
function parse(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new HttpError(
      400,
      'INVALID_INPUT',
      result.error.issues[0]?.message?.slice(0, 200) || 'Dữ liệu không hợp lệ.',
    );
  return result.data;
}
const wrap = (f) => async (req, res) => res.json({ success: true, data: await f(req) });
r.get(
  '/summary',
  wrap((req) => s.scenariosSummary(req.user.id)),
);
r.get(
  '/',
  wrap((req) =>
    s.listScenarios(req.user.id, parse(z.object({ projectId: id }).strict(), req.query).projectId),
  ),
);
r.post(
  '/',
  wrap((req) => s.createScenario(req.user.id, parse(create, req.body))),
);
r.get(
  '/runs/:id',
  wrap((req) => s.getScenarioRun(req.user.id, parse(id, req.params.id))),
);
r.post(
  '/runs/:id/cancel',
  wrap((req) => s.cancelScenario(req.user.id, parse(id, req.params.id))),
);
r.get(
  '/:id',
  wrap((req) => s.getScenario(req.user.id, parse(id, req.params.id))),
);
r.patch(
  '/:id',
  wrap((req) => s.updateScenario(req.user.id, parse(id, req.params.id), parse(patch, req.body))),
);
r.delete(
  '/:id',
  wrap((req) => s.deleteScenario(req.user.id, parse(id, req.params.id))),
);
r.post(
  '/:id/run',
  executionRateLimit,
  wrap((req) =>
    s.startScenario(
      req.user.id,
      parse(id, req.params.id),
      parse(environment, req.body ?? {}).environmentId ?? null,
    ),
  ),
);
r.get(
  '/:id/runs',
  wrap((req) => s.listScenarioRuns(req.user.id, parse(id, req.params.id))),
);
r.post(
  '/:id/baseline',
  wrap((req) =>
    s.setBaseline(
      req.user.id,
      parse(id, req.params.id),
      parse(z.object({ runId: id }).strict(), req.body).runId,
    ),
  ),
);
r.get(
  '/:id/analysis',
  wrap((req) => s.scenarioAnalysis(req.user.id, parse(id, req.params.id))),
);
r.get(
  '/:id/report',
  wrap((req) => s.exportScenarioReport(req.user.id, parse(id, req.params.id))),
);
r.post(
  '/ai/generate',
  executionRateLimit,
  wrap((req) => {
    const input = parse(
      z.object({ projectId: id, description: z.string().min(10).max(600) }).strict(),
      req.body,
    );
    return s.generateScenarioAi(req.user.id, input.projectId, input.description);
  }),
);
export default r;
