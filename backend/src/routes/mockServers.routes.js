import { Router } from 'express';
import { z } from 'zod';
import { patchSchemaWithoutDefaults } from '../lib/patchSchema.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { HttpError } from '../utils/HttpError.js';
import { validatePathPattern } from '../lib/mockEngine.js';
import * as mocks from '../services/mockServers.service.js';
import { generateMockBlueprint } from '../services/mockAiProvider.service.js';

const router = Router();
router.use(requireAuth);
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
const uuid = z.uuid();
const state = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,39}$/);
const name = z.string().trim().min(2).max(100);
const serverData = z.object({ name, description: z.string().trim().max(500).default('') }).strict();
const serverPatch = z
  .object({
    name: name.optional(),
    description: z.string().trim().max(500).optional(),
    isEnabled: z.boolean().optional(),
    scenarioState: state.optional(),
  })
  .strict()
  .refine((x) => Object.keys(x).length > 0);
const jsonValue = z
  .unknown()
  .refine(
    (v) => v !== undefined && v !== null && typeof v === 'object' && JSON.stringify(v).length <= 12000,
    'JSON response không hợp lệ hoặc quá dài.',
  );
const headers = z
  .record(z.string().regex(/^[A-Za-z0-9-]{1,80}$/), z.string().max(500))
  .refine((v) => Object.keys(v).length <= 15);
const rule = z
  .object({
    source: z.enum(['QUERY', 'HEADER', 'BODY', 'PATH']),
    key: z.string().min(1).max(80),
    operator: z.enum(['EQ', 'NEQ', 'EXISTS', 'CONTAINS']),
    value: z.string().max(300).default(''),
  })
  .strict()
  .refine(
    (r) =>
      r.source === 'HEADER'
        ? /^[A-Za-z0-9-]{1,80}$/.test(r.key)
        : /^[A-Za-z_][A-Za-z0-9_]{0,63}(?:\.[A-Za-z_][A-Za-z0-9_]{0,63}){0,4}$/.test(r.key),
    'Tên trường không hợp lệ.',
  );
const endpointData = z
  .object({
    name,
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
    pathPattern: z
      .string()
      .refine(validatePathPattern, 'Đường dẫn phải có dạng /orders/:id, không chứa query.'),
    priority: z.number().int().min(0).max(100).default(0),
    matchRules: z.array(rule).max(8).default([]),
    requireState: state.nullable().default(null),
    setState: state.nullable().default(null),
    statusCode: z.number().int().min(100).max(599).default(200),
    responseHeaders: headers.default({}),
    responseBody: jsonValue.default({}),
    delayMs: z.number().int().min(0).max(10000).default(0),
    fault: z.enum(['TIMEOUT', 'NETWORK']).nullable().default(null),
    isEnabled: z.boolean().default(true),
  })
  .strict();
const endpointPatch = patchSchemaWithoutDefaults(endpointData);
const previewBody = z
  .object({
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
    path: z.string().min(1).max(200),
    query: z.string().max(1000).default(''),
    headers: headers.default({}),
    body: z.string().max(100000).nullable().default(null),
  })
  .strict();
function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new HttpError(
      400,
      'INVALID_MOCK_INPUT',
      result.error.issues[0]?.message || 'Dữ liệu Mock không hợp lệ.',
    );
  return result.data;
}
const id = (req) => parse(uuid, req.params.serverId);
const eId = (req) => parse(uuid, req.params.endpointId);
const reply = (fn) => async (req, res) => res.json({ success: true, data: await fn(req) });
router.get(
  '/',
  reply((req) => mocks.listServers(req.user.id)),
);
router.post('/', async (req, res) =>
  res
    .status(201)
    .json({ success: true, data: await mocks.createServer(req.user.id, parse(serverData, req.body)) }),
);
router.post(
  '/ai/generate',
  reply((req) =>
    generateMockBlueprint(
      req.user.id,
      parse(z.object({ description: z.string().min(12).max(1200) }).strict(), req.body).description,
    ),
  ),
);
router.get(
  '/:serverId',
  reply((req) => mocks.getServer(req.user.id, id(req))),
);
router.patch(
  '/:serverId',
  reply((req) => mocks.patchServer(req.user.id, id(req), parse(serverPatch, req.body))),
);
router.delete(
  '/:serverId',
  reply((req) =>
    mocks.deleteServer(
      req.user.id,
      id(req),
      parse(z.object({ confirmName: z.string().min(1).max(100) }).strict(), req.body).confirmName,
    ),
  ),
);
router.get(
  '/:serverId/endpoints',
  reply((req) => mocks.listEndpoints(req.user.id, id(req))),
);
router.post('/:serverId/endpoints', async (req, res) =>
  res
    .status(201)
    .json({
      success: true,
      data: await mocks.saveEndpoint(req.user.id, id(req), parse(endpointData, req.body)),
    }),
);
router.patch(
  '/:serverId/endpoints/:endpointId',
  reply((req) => mocks.saveEndpoint(req.user.id, id(req), parse(endpointPatch, req.body), eId(req))),
);
router.delete(
  '/:serverId/endpoints/:endpointId',
  reply((req) => mocks.deleteEndpoint(req.user.id, id(req), eId(req))),
);
router.get(
  '/:serverId/logs',
  reply((req) =>
    mocks.listLogs(
      req.user.id,
      id(req),
      parse(z.coerce.number().int().min(1).max(100), req.query.limit ?? 50),
    ),
  ),
);
router.delete(
  '/:serverId/logs',
  reply((req) => mocks.clearLogs(req.user.id, id(req))),
);
router.post(
  '/:serverId/preview',
  reply((req) => mocks.preview(req.user.id, id(req), parse(previewBody, req.body))),
);
export default router;
