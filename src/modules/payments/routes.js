// Payment routes (docs/architecture/payments.md, docs/security/permission-matrix.md).
// The webhook router takes the raw body and must be mounted before express.json().
import express, { Router } from 'express';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { validateParams } from '../../core/http/validate.js';
import { clientInfo } from '../auth/index.js';
import { notConfigured, paymentIdParams } from './service.js';

export const WEBHOOK_PATH = '/api/v1/payments/webhooks/razorpay';

export function paymentWebhookRoutes({ payments, limiter }) {
  const router = Router();
  const guards = limiter ? [limiter] : [];
  router.post(WEBHOOK_PATH, ...guards, express.raw({ type: '*/*', limit: '256kb' }), async (req, res) => {
    if (!payments) throw notConfigured();
    const result = await payments.handleWebhook({
      rawBody: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
      signature: req.get('x-razorpay-signature'),
      eventId: req.get('x-razorpay-event-id'),
    });
    sendData(res, { received: true, duplicate: result.duplicate });
  });
  return router;
}

export function paymentRoutes({ payments, authenticate }) {
  const router = Router();
  const customerOnly = [authenticate, requireRole('CUSTOMER')];
  const adminOnly = [authenticate, requireRole('ADMIN')];
  const need = (req, res, next) => (payments ? next() : next(notConfigured()));
  const withPaymentId = validateParams(paymentIdParams);

  router.post('/payments/orders', ...customerOnly, need, async (req, res) => {
    sendData(res, await payments.createOrder(req.principal, req.body ?? {}), { status: 201 });
  });
  router.post('/payments/verify', ...customerOnly, need, async (req, res) => {
    sendData(res, await payments.verify(req.principal, req.body ?? {}));
  });
  router.get('/admin/payments/:paymentId/refunds', ...adminOnly, need, withPaymentId, async (req, res) => {
    sendData(res, await payments.listRefunds(req.validParams.paymentId));
  });
  router.post('/admin/payments/:paymentId/refunds', ...adminOnly, need, withPaymentId, async (req, res) => {
    sendData(res, await payments.adminRefund(req.principal, req.validParams.paymentId, req.body ?? {}, clientInfo(req)), {
      status: 201,
    });
  });
  return router;
}
