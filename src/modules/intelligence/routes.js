// Consultation intelligence routes (docs/security/permission-matrix.md). Ownership in the service.
import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { validateParams } from '../../core/http/validate.js';
import { clientInfo } from '../auth/index.js';

const idParams = z.object({ id: z.uuid() }).strict();

export function intelligenceRoutes({ intelligence, authenticate }) {
  const router = Router();
  const withId = validateParams(idParams);
  const auth = (...roles) => [authenticate, requireRole(...roles)];

  router.get('/consultations/:id/intelligence', ...auth('CUSTOMER', 'ASTROLOGER', 'ADMIN'), withId, async (req, res) => {
    sendData(res, await intelligence.getIntelligence(req.principal, req.params.id, clientInfo(req)));
  });
  router.delete('/consultations/:id/summary', ...auth('CUSTOMER'), withId, async (req, res) => {
    sendData(res, await intelligence.deleteSummary(req.principal, req.params.id));
  });
  router.get('/me/consultation-history', ...auth('CUSTOMER'), async (req, res) => {
    sendData(res, await intelligence.customerHistory(req.principal));
  });
  router.get('/customers/:id/consultation-history', ...auth('ASTROLOGER', 'ADMIN'), withId, async (req, res) => {
    sendData(res, await intelligence.staffHistory(req.principal, req.params.id, clientInfo(req)));
  });
  router.post('/admin/consultations/:id/ai/retry', ...auth('ADMIN'), withId, async (req, res) => {
    sendData(res, await intelligence.retry(req.principal, req.params.id, clientInfo(req)), { status: 202 });
  });
  return router;
}
