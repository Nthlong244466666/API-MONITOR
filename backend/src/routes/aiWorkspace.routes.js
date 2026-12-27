// Opt-in AI generation. No route here writes Request/Collection/Monitor/Environment data.
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.middleware.js';
import { HttpError } from '../utils/HttpError.js';
import { generateAiWorkspace } from '../services/aiWorkspace.service.js';
const router = Router();
router.use(requireAuth);
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
const schema = z
  .object({
    mode: z.enum(['requests', 'assertions', 'testing', 'environments', 'monitors', 'incidents', 'reports']),
    prompt: z.string().trim().min(12).max(1200),
    requestId: z.uuid().optional(),
    requestIds: z
      .array(z.uuid())
      .max(30)
      .refine((x) => new Set(x).size === x.length)
      .optional(),
    incidentId: z.uuid().optional(),
  })
  .strict();
router.post('/generate', async (req, res) => {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) throw new HttpError(400, 'INVALID_AI_REQUEST', 'Mô tả hoặc phạm vi AI không hợp lệ.');
  const result = await generateAiWorkspace(req.user.id, parsed.data);
  res.json({ success: true, data: result });
});
export default router;
