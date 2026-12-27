import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/auth.middleware.js';
import * as controller from '../controllers/reports.controller.js';

const router = Router();
router.use(requireAuth);
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});
router.get('/collections', controller.collections);
router.get('/overview', controller.overview);
router.get('/export/history', controller.exportHistory);
router.get('/history', controller.history);
router.get('/runs/:id', controller.detail);
router.get('/compare', controller.compare);
const aiLimiter = rateLimit({
  windowMs: 60000,
  limit: 4,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => req.user.id,
  handler: (_req, res) =>
    res
      .status(429)
      .json({
        success: false,
        error: { code: 'AI_RATE_LIMITED', message: 'Vui lòng thử phân tích AI sau.' },
      }),
});
router.post('/analyze', aiLimiter, controller.analyze);
export default router;
