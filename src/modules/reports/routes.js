// Report routes (docs/security/permission-matrix.md).
import express, { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { validateBody, validateParams } from '../../core/http/validate.js';
import { clientInfo } from '../auth/index.js';
import { MAX_ATTACHMENT_BYTES, reportContentSchema } from './service.js';

const idParams = z.object({ id: z.uuid() }).strict();

export function reportRoutes({ reports, authenticate }) {
  const router = Router();
  const withId = validateParams(idParams);
  const auth = (...roles) => [authenticate, requireRole(...roles)];

  router.post('/consultations/:id/reports', ...auth('ASTROLOGER'), withId, async (req, res) => {
    sendData(res, await reports.createDraft(req.principal, req.params.id), { status: 201 });
  });
  router.get('/consultations/:id/reports', ...auth('CUSTOMER', 'ASTROLOGER', 'ADMIN'), withId, async (req, res) => {
    sendData(res, await reports.list(req.principal, req.params.id));
  });
  router.patch('/reports/:id', ...auth('ASTROLOGER'), withId, validateBody(reportContentSchema), async (req, res) => {
    sendData(res, await reports.updateDraft(req.principal, req.params.id, req.body));
  });
  router.post('/reports/:id/approve', ...auth('ASTROLOGER'), withId, async (req, res) => {
    sendData(res, await reports.approve(req.principal, req.params.id));
  });
  router.post('/reports/:id/release', ...auth('ASTROLOGER'), withId, async (req, res) => {
    sendData(res, await reports.release(req.principal, req.params.id));
  });
  router.put('/reports/:id/attachment', ...auth('ASTROLOGER'), withId,
    express.raw({ type: () => true, limit: MAX_ATTACHMENT_BYTES }), async (req, res) => {
      sendData(res, await reports.uploadAttachment(req.principal, req.params.id, req.body, req.get('content-type')));
    });
  router.get('/reports/:id/download', ...auth('CUSTOMER', 'ASTROLOGER', 'ADMIN'), withId, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    sendData(res, await reports.download(req.principal, req.params.id, clientInfo(req)));
  });
  return router;
}
