// Admin moderation routes (docs/security/permission-matrix.md). ADMIN role only; the actor is the
// verified principal, never a request field.
import { Router } from 'express';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { validateParams } from '../../core/http/validate.js';
import { clientInfo } from '../auth/index.js';
import { userIdParams } from './service.js';

export function adminRoutes({ moderation, authenticate }) {
  const router = Router();
  const adminOnly = [authenticate, requireRole('ADMIN')];
  const withUserId = validateParams(userIdParams);

  router.get('/admin/users', ...adminOnly, async (req, res) => {
    const { users, nextCursor } = await moderation.list(req.query);
    sendData(res, users, { meta: { nextCursor } });
  });

  router.post('/admin/users/:userId/suspend', ...adminOnly, withUserId, async (req, res) => {
    const result = await moderation.suspend(req.principal, req.validParams.userId, req.body, clientInfo(req));
    sendData(res, result);
  });

  router.post('/admin/users/:userId/reactivate', ...adminOnly, withUserId, async (req, res) => {
    const result = await moderation.reactivate(req.principal, req.validParams.userId, req.body, clientInfo(req));
    sendData(res, result);
  });

  return router;
}
