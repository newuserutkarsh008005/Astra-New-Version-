// Review routes (docs/security/permission-matrix.md). The public list needs no auth.
import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { validateBody, validateParams } from '../../core/http/validate.js';
import { hideReviewSchema, reportReviewSchema, reviewSchema } from './service.js';

const idParams = z.object({ id: z.uuid() }).strict();

export function reviewRoutes({ reviews, authenticate }) {
  const router = Router();
  const withId = validateParams(idParams);
  const auth = (...roles) => [authenticate, requireRole(...roles)];

  router.get('/reviews', async (_req, res) => sendData(res, await reviews.listPublic()));
  router.post('/bookings/:id/review', ...auth('CUSTOMER'), withId, validateBody(reviewSchema), async (req, res) => {
    sendData(res, await reviews.create(req.principal, req.params.id, req.body), { status: 201 });
  });
  router.post('/reviews/:id/report', authenticate, withId, validateBody(reportReviewSchema), async (req, res) => {
    sendData(res, await reviews.report(req.principal, req.params.id, req.body), { status: 201 });
  });
  router.get('/admin/reviews/reported', ...auth('ADMIN'), async (_req, res) => sendData(res, await reviews.listReported()));
  router.post('/admin/reviews/:id/hide', ...auth('ADMIN'), withId, validateBody(hideReviewSchema), async (req, res) => {
    sendData(res, await reviews.setHidden(req.principal, req.params.id, true, req.body.reason));
  });
  router.post('/admin/reviews/:id/unhide', ...auth('ADMIN'), withId, validateBody(hideReviewSchema), async (req, res) => {
    sendData(res, await reviews.setHidden(req.principal, req.params.id, false, req.body.reason));
  });
  return router;
}
