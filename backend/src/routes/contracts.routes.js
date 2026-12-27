import { Router } from 'express';
import { z } from 'zod';
import { patchSchemaWithoutDefaults } from '../lib/patchSchema.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { HttpError } from '../utils/HttpError.js';
import * as service from '../services/contract.service.js';
const router = Router();
router.use(requireAuth);
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
const uuid = z.uuid();
const create = z
  .object({
    projectId: uuid,
    name: z.string().trim().min(2).max(120),
    version: z.string().trim().min(1).max(40),
    source: z.string().min(2).max(512000),
    format: z.enum(['auto', 'json', 'yaml']).default('auto'),
  })
  .strict();
const update = patchSchemaWithoutDefaults(create.omit({ projectId: true }));
const parse = (schema, input) => {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, 'INVALID_INPUT', 'Dữ liệu Contract không hợp lệ.');
  return parsed.data;
};
const wrap = (fn) => async (req, res, next) => {
  try {
    res.json({ success: true, data: await fn(req) });
  } catch (e) {
    next(e);
  }
};
router.get(
  '/',
  wrap((req) =>
    service.listContracts(req.user.id, parse(z.object({ projectId: uuid }).strict(), req.query).projectId),
  ),
);
router.post(
  '/',
  wrap((req) => service.createContract(req.user.id, parse(create, req.body))),
);
router.get(
  '/compare',
  wrap((req) => {
    const x = parse(z.object({ left: uuid, right: uuid }).strict(), req.query);
    return service.compareContractVersions(req.user.id, x.left, x.right);
  }),
);
router.get(
  '/summary',
  wrap((req) => service.contractSummary(req.user.id)),
);
router.get(
  '/:id',
  wrap((req) => service.ownedContract(req.user.id, parse(uuid, req.params.id))),
);
router.patch(
  '/:id',
  wrap((req) => service.updateContract(req.user.id, parse(uuid, req.params.id), parse(update, req.body))),
);
router.delete(
  '/:id',
  wrap((req) => service.deleteContract(req.user.id, parse(uuid, req.params.id))),
);
router.post(
  '/:id/bind',
  wrap((req) =>
    service.bindContract(
      req.user.id,
      parse(uuid, req.params.id),
      parse(z.object({ requestId: uuid }).strict(), req.body).requestId,
    ),
  ),
);
router.delete(
  '/:id/bind/:requestId',
  wrap((req) =>
    service.unbindContract(req.user.id, parse(uuid, req.params.id), parse(uuid, req.params.requestId)),
  ),
);
router.post(
  '/:id/validate',
  wrap((req) =>
    service.validateSample(
      req.user.id,
      parse(uuid, req.params.id),
      parse(
        z
          .object({
            method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
            url: z.string().max(2048),
            statusCode: z.number().int().min(100).max(599),
            headers: z.record(z.string(), z.string()).default({}),
            body: z.string().max(100000),
          })
          .strict(),
        req.body,
      ),
    ),
  ),
);
router.get(
  '/:id/checks',
  wrap((req) => service.contractChecks(req.user.id, parse(uuid, req.params.id))),
);
router.post(
  '/:id/review-ai',
  wrap((req) => service.reviewContractAi(req.user.id, parse(uuid, req.params.id))),
);
router.post(
  '/generate-ai',
  wrap((req) =>
    service.generateContractAi(
      req.user.id,
      parse(
        z.object({ projectId: uuid, description: z.string().trim().min(10).max(700) }).strict(),
        req.body,
      ),
    ),
  ),
);
export default router;
