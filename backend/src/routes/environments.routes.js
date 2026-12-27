import { Router } from 'express';
import { z } from 'zod';
import { patchSchemaWithoutDefaults } from '../lib/patchSchema.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { HttpError } from '../utils/HttpError.js';
import * as service from '../services/environment.service.js';

const router = Router();
router.use(requireAuth);
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
const uuid = z.uuid();
const envCreate = z
  .object({ name: z.string().trim().min(2).max(80), description: z.string().trim().max(300).default('') })
  .strict();
const envPatch = patchSchemaWithoutDefaults(envCreate);
const variable = z
  .object({
    name: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/),
    value: z.string().max(4096),
    isSecret: z.boolean(),
  })
  .strict();
const parse = (schema, v) => {
  const result = schema.safeParse(v);
  if (!result.success) throw new HttpError(400, 'INVALID_INPUT', 'Dữ liệu gửi lên không hợp lệ.');
  return result.data;
};
const wrap = (handler) => async (req, res) => res.json({ success: true, data: await handler(req) });
router.get(
  '/',
  wrap((req) => service.listEnvironments(req.user.id)),
);
router.post(
  '/',
  wrap((req) => service.createEnvironment(req.user.id, parse(envCreate, req.body))),
);
router.patch(
  '/:id',
  wrap((req) =>
    service.updateEnvironment(req.user.id, parse(uuid, req.params.id), parse(envPatch, req.body)),
  ),
);
router.delete(
  '/:id',
  wrap((req) => service.deleteEnvironment(req.user.id, parse(uuid, req.params.id))),
);
router.get(
  '/:id/variables',
  wrap((req) => service.listVariables(req.user.id, parse(uuid, req.params.id))),
);
router.put(
  '/:id/variables',
  wrap((req) => service.upsertVariable(req.user.id, parse(uuid, req.params.id), parse(variable, req.body))),
);
router.delete(
  '/:id/variables/:name',
  wrap((req) =>
    service.removeVariable(
      req.user.id,
      parse(uuid, req.params.id),
      parse(variable.shape.name, req.params.name),
    ),
  ),
);
export default router;
