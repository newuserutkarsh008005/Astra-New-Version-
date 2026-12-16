// Consultation routes (docs/security/permission-matrix.md). Ownership is enforced in the service.
import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { parseOrThrow, validateParams } from '../../core/http/validate.js';
import { clientInfo } from '../auth/index.js';
import { consentSchema, segmentsSchema } from './service.js';

const idParams = z.object({ id: z.uuid() }).strict();

export function consultationRoutes({ consultations, authenticate, transcriptLimiter }) {
  const router = Router();
  const anyRole = [authenticate, requireRole('CUSTOMER', 'ASTROLOGER', 'ADMIN')];
  const parties = [authenticate, requireRole('CUSTOMER', 'ASTROLOGER')];
  const withId = validateParams(idParams);
  const limited = transcriptLimiter ? [transcriptLimiter] : [];

  router.get('/consultations', ...anyRole, async (req, res) => {
    sendData(res, await consultations.list(req.principal));
  });
  router.get('/consultations/:id', ...anyRole, withId, async (req, res) => {
    sendData(res, await consultations.get(req.principal, req.params.id, clientInfo(req)));
  });
  router.post('/consultations/:id/start', ...parties, withId, async (req, res) => {
    sendData(res, await consultations.start(req.principal, req.params.id));
  });
  router.post('/consultations/:id/end', ...parties, withId, async (req, res) => {
    sendData(res, await consultations.end(req.principal, req.params.id));
  });
  router.get('/consultations/:id/consent', ...parties, withId, async (req, res) => {
    sendData(res, await consultations.getConsent(req.principal, req.params.id));
  });
  router.put('/consultations/:id/consent', ...parties, withId, async (req, res) => {
    const body = parseOrThrow(consentSchema, req.body ?? {});
    sendData(res, await consultations.setConsent(req.principal, req.params.id, body, clientInfo(req)));
  });
  router.post('/consultations/:id/segments', ...limited, ...parties, withId, async (req, res) => {
    const body = parseOrThrow(segmentsSchema, req.body ?? {});
    sendData(res, await consultations.addSegments(req.principal, req.params.id, body), { status: 202 });
  });
  return router;
}
