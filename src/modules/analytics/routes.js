// Admin analytics routes.
import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { parseOrThrow } from '../../core/http/validate.js';

const querySchema = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }).strict();

export function analyticsRoutes({ analytics, authenticate }) {
  const router = Router();
  router.get('/admin/analytics/overview', authenticate, requireRole('ADMIN'), async (req, res) => {
    sendData(res, await analytics.overview(parseOrThrow(querySchema, req.query)));
  });
  return router;
}
