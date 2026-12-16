// Availability routes (docs/security/permission-matrix.md). Slot listing and the current
// configuration are public; blocks are ASTROLOGER or ADMIN; configuration changes are ADMIN only.
import { Router } from 'express';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { validateParams } from '../../core/http/validate.js';
import { clientInfo } from '../auth/index.js';
import { blockIdParams } from './service.js';

export function availabilityRoutes({ availability, authenticate }) {
  const router = Router();
  const scheduleStaff = [authenticate, requireRole('ASTROLOGER', 'ADMIN')];
  const adminOnly = [authenticate, requireRole('ADMIN')];

  router.get('/availability/slots', async (req, res) => {
    const { slots, meta } = await availability.listSlots(req.query);
    sendData(res, slots, { meta });
  });

  router.get('/availability/config', async (req, res) => {
    sendData(res, await availability.getConfig());
  });

  router.post('/admin/config', ...adminOnly, async (req, res) => {
    sendData(res, await availability.updateConfig(req.principal, req.body, clientInfo(req)), { status: 201 });
  });

  router.get('/availability/blocks', ...scheduleStaff, async (req, res) => {
    sendData(res, await availability.listBlocks(req.query));
  });

  router.post('/availability/blocks', ...scheduleStaff, async (req, res) => {
    sendData(res, await availability.createBlock(req.principal, req.body), { status: 201 });
  });

  router.delete('/availability/blocks/:blockId', ...scheduleStaff, validateParams(blockIdParams), async (req, res) => {
    await availability.removeBlock(req.principal, req.validParams.blockId);
    res.status(204).end();
  });

  return router;
}
