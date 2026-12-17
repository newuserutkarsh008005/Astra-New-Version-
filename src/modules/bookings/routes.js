// Booking routes (docs/security/permission-matrix.md). Customers act only on their own bookings
// (owner comes from the verified principal); ASTRA has one astrologer, who sees every booking;
// admin reads and cancellations are audited.
import { Router } from 'express';
import { requireRole } from '../../core/middleware/require-role.js';
import { sendData } from '../../core/http/response.js';
import { validateParams } from '../../core/http/validate.js';
import { clientInfo } from '../auth/index.js';
import { bookingIdParams } from './service.js';
import { computeChart } from '../customers/index.js';
import { notFound } from '../../core/errors/app-error.js';

const listMeta = ({ nextCursor }) => ({ nextCursor });

export function bookingRoutes({ bookings, authenticate }) {
  const router = Router();
  const customerOnly = [authenticate, requireRole('CUSTOMER')];
  const astrologerOnly = [authenticate, requireRole('ASTROLOGER')];
  const adminOnly = [authenticate, requireRole('ADMIN')];
  const withBookingId = validateParams(bookingIdParams);
  const id = (req) => req.validParams.bookingId;

  // Customer
  router.post('/bookings', ...customerOnly, async (req, res) => {
    sendData(res, await bookings.reserve(req.principal, req.body ?? {}, clientInfo(req)), { status: 201 });
  });
  router.get('/bookings', ...customerOnly, async (req, res) => {
    const result = await bookings.listMine(req.principal, req.query);
    sendData(res, result.bookings, { meta: listMeta(result) });
  });
  router.get('/bookings/:bookingId', ...customerOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.getMine(req.principal, id(req)));
  });
  router.post('/bookings/:bookingId/abandon', ...customerOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.abandon(req.principal, id(req)));
  });
  router.post('/bookings/:bookingId/cancel', ...customerOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.cancelAsCustomer(req.principal, id(req), req.body ?? {}));
  });
  router.post('/bookings/:bookingId/reschedule', ...customerOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.reschedule(req.principal, id(req), req.body ?? {}));
  });
  router.post('/bookings/:bookingId/proposal/accept', ...customerOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.acceptProposal(req.principal, id(req)));
  });
  router.post('/bookings/:bookingId/proposal/decline', ...customerOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.declineProposal(req.principal, id(req)));
  });

  // Astrologer
  router.get('/astrologer/bookings', ...astrologerOnly, async (req, res) => {
    const result = await bookings.listForAstrologer(req.principal, req.query);
    sendData(res, result.bookings, { meta: listMeta(result) });
  });
  router.get('/astrologer/bookings/:bookingId', ...astrologerOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.getForAstrologer(req.principal, id(req)));
  });
  router.get('/astrologer/bookings/:bookingId/chart', ...astrologerOnly, withBookingId, async (req, res) => {
    const booking = await bookings.getForAstrologer(req.principal, id(req));
    if (!booking.chartSnapshot) throw notFound('Booking has no birth chart');
    sendData(res, computeChart(booking.chartSnapshot));
  });
  router.post('/astrologer/bookings/:bookingId/cancel', ...astrologerOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.cancelAsAstrologer(req.principal, id(req), req.body ?? {}));
  });
  router.post('/astrologer/bookings/:bookingId/propose', ...astrologerOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.propose(req.principal, id(req), req.body ?? {}));
  });

  // Admin
  router.get('/admin/bookings', ...adminOnly, async (req, res) => {
    const result = await bookings.listForAdmin(req.principal, req.query, clientInfo(req));
    sendData(res, result.bookings, { meta: listMeta(result) });
  });
  router.get('/admin/bookings/:bookingId', ...adminOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.getForAdmin(req.principal, id(req), clientInfo(req)));
  });
  router.post('/admin/bookings/:bookingId/cancel', ...adminOnly, withBookingId, async (req, res) => {
    sendData(res, await bookings.cancelAsAdmin(req.principal, id(req), req.body ?? {}, clientInfo(req)));
  });

  return router;
}
