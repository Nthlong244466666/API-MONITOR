import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import { listAccountRequests } from '../services/requestCatalog.service.js';
import {
  updateOrganization,
  batchOrganization,
  duplicateRequest,
  organizationStats,
} from '../services/requestOrganization.service.js';
import { z } from 'zod';
import { HttpError } from '../utils/HttpError.js';

const router = Router();
router.use(requireAuth);
const schema = z
  .object({
    search: z.string().trim().max(100).optional().default(''),
    workspaceId: z.uuid().optional(),
    projectId: z.uuid().optional(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']).optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    favorites: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => v === 'true'),
    tag: z.string().trim().max(24).optional().default(''),
    sort: z
      .enum([
        'updatedDesc',
        'updatedAsc',
        'nameAsc',
        'nameDesc',
        'createdDesc',
        'createdAsc',
        'favoritesFirst',
      ])
      .default('updatedDesc'),
  })
  .strict();

const statsQuery = z.object({ workspaceId: z.uuid().optional(), projectId: z.uuid().optional() }).strict();
const updateSchema = z
  .object({ isFavorite: z.boolean().optional(), tags: z.array(z.string()).max(10).optional() })
  .strict();
const batchSchema = z
  .object({
    ids: z
      .array(z.uuid())
      .min(1)
      .max(50)
      .refine((v) => new Set(v).size === v.length),
    operation: z.enum(['favorite', 'unfavorite', 'addTags']),
    tags: z.array(z.string()).max(10).optional(),
  })
  .strict()
  .refine((v) => v.operation !== 'addTags' || (v.tags && v.tags.length > 0));
const parse = (schema, value) => {
  const data = schema.safeParse(value);
  if (!data.success) throw new HttpError(400, 'INVALID_INPUT', 'Invalid request data');
  return data.data;
};
router.get('/stats', async (req, res) => {
  const data = await organizationStats(req.user.id, parse(statsQuery, req.query));
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, data });
});
router.patch('/bulk', async (req, res) => {
  const data = await batchOrganization(req.user.id, parse(batchSchema, req.body));
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, data });
});
router.patch('/:requestId/organize', async (req, res) => {
  const data = await updateOrganization(
    req.user.id,
    parse(z.uuid(), req.params.requestId),
    parse(updateSchema, req.body),
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, data });
});
router.post('/:requestId/duplicate', async (req, res) => {
  const data = await duplicateRequest(req.user.id, parse(z.uuid(), req.params.requestId));
  res.setHeader('Cache-Control', 'no-store');
  res.status(201).json({ success: true, data });
});
router.get('/', async (req, res) => {
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, 'INVALID_QUERY', 'Invalid catalog query');
  const data = await listAccountRequests(req.user.id, parsed.data);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ success: true, data });
});
export default router;
