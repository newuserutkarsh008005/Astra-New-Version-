// Astrologer profile routes. GET /astrologer is public (customers see who they are booking);
// the profile is written only by the allow-listed astrologer (docs/security/permission-matrix.md).
import { Router } from 'express';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';

export function astrologerRoutes({ astrologers, authenticate }) {
  const router = Router();
  const astrologerOnly = [authenticate, requireRole('ASTROLOGER')];

  router.get('/astrologer', async (req, res) => {
    sendData(res, await astrologers.getPublic());
  });

  router.get('/astrologer/profile', ...astrologerOnly, async (req, res) => {
    sendData(res, await astrologers.getOwn(req.principal));
  });

  router.put('/astrologer/profile', ...astrologerOnly, async (req, res) => {
    sendData(res, await astrologers.upsertOwn(req.principal, req.body));
  });

  return router;
}
