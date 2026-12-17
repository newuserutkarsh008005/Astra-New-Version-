// Astrologer profile routes. GET /astrologer is public (customers see who they are booking);
// the profile is written only by the allow-listed astrologer (docs/security/permission-matrix.md).
import { Router } from 'express';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';

export function astrologerRoutes({ astrologers, services, authenticate }) {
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

  // Service catalogue (ADR 0016). Public list shows active services only; writes are owner-only.
  if (services) {
    router.get('/services', async (req, res) => {
      sendData(res, await services.listActive());
    });
    router.get('/astrologer/services', ...astrologerOnly, async (req, res) => {
      sendData(res, await services.listAll(req.principal));
    });
    router.post('/astrologer/services', ...astrologerOnly, async (req, res) => {
      sendData(res, await services.create(req.principal, req.body), { status: 201 });
    });
    router.patch('/astrologer/services/:id', ...astrologerOnly, async (req, res) => {
      sendData(res, await services.update(req.principal, req.params.id, req.body));
    });
    router.delete('/astrologer/services/:id', ...astrologerOnly, async (req, res) => {
      sendData(res, await services.deactivate(req.principal, req.params.id));
    });
  }

  return router;
}
