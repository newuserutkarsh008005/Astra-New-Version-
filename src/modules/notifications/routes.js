// Notification routes: a user sees only their own notifications.
import { Router } from 'express';
import { z } from 'zod';
import { sendData } from '../../core/http/response.js';
import { validateParams } from '../../core/http/validate.js';

const idParams = z.object({ id: z.uuid() }).strict();

export function notificationRoutes({ notifications, authenticate }) {
  const router = Router();
  router.get('/me/notifications', authenticate, async (req, res) => {
    sendData(res, await notifications.listMine(req.principal));
  });
  router.post('/me/notifications/:id/read', authenticate, validateParams(idParams), async (req, res) => {
    sendData(res, await notifications.markRead(req.principal, req.params.id));
  });
  return router;
}
