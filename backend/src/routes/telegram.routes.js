import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireAuthOrigin } from '../middleware/authOrigin.middleware.js';
import { HttpError } from '../utils/HttpError.js';
import * as service from '../services/telegramAlerts.service.js';
const router = Router();
router.use(requireAuth);
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
const mutationLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Vui lòng thử lại sau.' } },
});
router.get('/status', async (req, res) =>
  res.json({ success: true, data: await service.connectionStatus(req.user.id) }),
);
router.post('/link', requireAuthOrigin, mutationLimiter, async (req, res) =>
  res.json({ success: true, data: await service.startLink(req.user.id) }),
);
router.patch('/settings', requireAuthOrigin, async (req, res) => {
  const schema = z
    .object({
      enabled: z.boolean().optional(),
      notifyOpened: z.boolean().optional(),
      notifyResolved: z.boolean().optional(),
    })
    .strict()
    .refine((v) => Object.keys(v).length > 0);
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'INVALID_INPUT', 'Cài đặt không hợp lệ.');
  res.json({ success: true, data: await service.updateConnection(req.user.id, parsed.data) });
});
router.post(
  '/test',
  requireAuthOrigin,
  rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 3,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { success: false, error: { code: 'RATE_LIMITED', message: 'Thử lại sau.' } },
  }),
  async (req, res) => res.json({ success: true, data: await service.testTelegram(req.user.id) }),
);
router.delete('/link', requireAuthOrigin, async (req, res) =>
  res.json({ success: true, data: await service.removeConnection(req.user.id) }),
);
export default router;
