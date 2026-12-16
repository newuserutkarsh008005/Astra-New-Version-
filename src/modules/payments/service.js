// Payments module service (Phase 6, ADR 0010, docs/architecture/payments.md).
//
// Rules this file keeps:
// - A booking is confirmed only from a verified checkout signature or a verified webhook, and only
//   after the provider's payment record (amount, currency, order) matches the server-side payment.
// - No Razorpay call ever happens inside a database transaction. Intent (a Refund row) is written
//   first; the provider call follows; the outcome is recorded in a second short transaction.
// - Webhooks are deduplicated by the unique (provider, eventId) row, inserted before any effect.
// - An unknown refund outcome (timeout) is never blindly re-sent: reconcile() asks the provider.
// - Refund amount (D-07) = max(0, floor(paid × percent / 100) − Razorpay fee incl. GST).
// Secrets, card/UPI details and raw payloads are never logged; only provider and booking IDs.
import { z } from 'zod';
import { AppError, conflict, notFound } from '../../core/errors/app-error.js';
import { parseOrThrow } from '../../core/http/validate.js';
import { hmacSha256, safeEqual } from '../../core/security/crypto.js';
import { withTransaction } from '../../database/prisma.js';
import { ADVISORY_LOCK, lockForTransaction } from '../../database/locks.js';
import { RazorpayRejectedError, RazorpayUnavailableError } from '../../integrations/razorpay/client.js';
import { AUDIT_EVENTS, recordAudit } from '../auth/index.js';
import { OUTBOX_EVENTS, confirmPaidTx } from '../bookings/index.js';

const TX_OPTIONS = { timeoutMs: 10_000 };
const PROVIDER = 'razorpay';
export const STUCK_PAYMENT_MS = 15 * 60 * 1000;
const BATCH = 50;

export const verifySchema = z
  .object({
    orderId: z.string().min(1).max(64),
    paymentId: z.string().min(1).max(64),
    signature: z.string().min(1).max(256),
  })
  .strict();
export const createOrderSchema = z.object({ bookingId: z.uuid() }).strict();
export const adminRefundSchema = z
  .object({ amountPaise: z.number().int().positive(), reason: z.string().trim().min(3).max(500) })
  .strict();
export const paymentIdParams = z.object({ paymentId: z.uuid() }).strict();

const invalid = (code, message) => new AppError({ statusCode: 400, code, message });

export function notConfigured() {
  return new AppError({ statusCode: 503, code: 'PAYMENTS_NOT_CONFIGURED', message: 'Payments are not configured' });
}

/** D-07 refund amount in paise. Never call with an unknown fee. */
export function refundAmount({ paidPaise, percent, feePaise }) {
  if (!Number.isInteger(feePaise)) throw new Error('refund fee unknown');
  return Math.max(0, Math.floor((paidPaise * percent) / 100) - feePaise);
}

/** Razorpay receipts are capped at 40 characters; the refund row id is stable and unique. */
export const refundReceipt = (refundId) => `rf_${refundId.replaceAll('-', '')}`;

export function toPaymentView(p) {
  return {
    id: p.id,
    bookingId: p.bookingId,
    amountPaise: p.amountPaise,
    currency: p.currency,
    status: p.status,
    razorpayOrderId: p.razorpayOrderId,
    razorpayPaymentId: p.razorpayPaymentId,
    capturedAt: p.capturedAt,
  };
}

export function toRefundView(r) {
  return {
    id: r.id,
    paymentId: r.paymentId,
    bookingId: r.bookingId,
    amountPaise: r.amountPaise,
    currency: r.currency,
    status: r.status,
    reason: r.reason,
    percent: r.percent,
    grossPaise: r.grossPaise,
    feeDeductedPaise: r.feeDeductedPaise,
    razorpayRefundId: r.razorpayRefundId,
    createdAt: r.createdAt,
  };
}

const isUnique = (err) => err?.code === 'P2002';

export function createPaymentService({ prisma, razorpay, config, now = Date.now, logger }) {
  const keySecret = config.razorpay?.keySecret;
  const webhookSecret = config.razorpay?.webhookSecret;
  const log = logger ?? { info() {}, warn() {}, error() {} };

  function requireProvider() {
    if (!razorpay) throw notConfigured();
  }

  // ---------------------------------------------------------------- checkout

  async function createOrder(principal, input) {
    requireProvider();
    const { bookingId } = parseOrThrow(createOrderSchema, input);
    const booking = await prisma.booking.findFirst({ where: { id: bookingId, customerId: principal.userId } });
    if (!booking) throw notFound('Booking not found');
    if (booking.status !== 'PENDING_PAYMENT') throw conflict('BOOKING_NOT_PAYABLE', 'Booking is not awaiting payment');
    if (booking.holdExpiresAt && booking.holdExpiresAt <= new Date(now())) {
      throw conflict('BOOKING_NOT_PAYABLE', 'Booking hold has expired');
    }
    if (booking.paymentMethod !== 'RAZORPAY') throw conflict('BOOKING_NOT_PAYABLE', 'Booking is not paid by card/UPI');

    const existing = await prisma.payment.findUnique({ where: { bookingId } });
    if (existing) {
      if (existing.status !== 'CREATED') throw conflict('BOOKING_NOT_PAYABLE', 'Booking is already paid');
      return checkoutView(existing);
    }

    // Provider call outside any transaction. A concurrent second call may create a second order;
    // the unique bookingId makes only one Payment row win and the loser reuses it.
    const order = await razorpay.createOrder({
      amountPaise: booking.pricePaise,
      currency: booking.currency,
      receipt: booking.id,
      notes: { bookingId: booking.id },
    });
    try {
      const payment = await prisma.payment.create({
        data: {
          purpose: 'BOOKING',
          bookingId: booking.id,
          customerId: booking.customerId,
          amountPaise: booking.pricePaise,
          currency: booking.currency,
          razorpayOrderId: order.id,
        },
      });
      log.info({ bookingId, orderId: order.id }, 'payment order created');
      return checkoutView(payment);
    } catch (err) {
      if (!isUnique(err)) throw err;
      const winner = await prisma.payment.findUnique({ where: { bookingId } });
      if (!winner || winner.status !== 'CREATED') throw conflict('BOOKING_NOT_PAYABLE', 'Booking is already paid');
      return checkoutView(winner);
    }
  }

  function checkoutView(payment) {
    return {
      keyId: razorpay.keyId,
      orderId: payment.razorpayOrderId,
      amountPaise: payment.amountPaise,
      currency: payment.currency,
      paymentId: payment.id,
    };
  }

  async function verify(principal, input) {
    requireProvider();
    const { orderId, paymentId, signature } = parseOrThrow(verifySchema, input);
    const payment = await prisma.payment.findFirst({ where: { razorpayOrderId: orderId, customerId: principal.userId } });
    if (!payment) throw notFound('Payment not found');
    const expected = hmacSha256(keySecret, `${orderId}|${paymentId}`);
    if (!safeEqual(expected, signature)) throw invalid('INVALID_SIGNATURE', 'Payment signature is invalid');

    const remote = await razorpay.fetchPayment(paymentId);
    const result = await applyCaptured(remote, { source: 'checkout' });
    const fresh = await prisma.payment.findUnique({ where: { id: payment.id } });
    const booking = fresh.bookingId ? await prisma.booking.findUnique({ where: { id: fresh.bookingId } }) : null;
    return { outcome: result.outcome, payment: toPaymentView(fresh), bookingStatus: booking?.status ?? null };
  }

  // ---------------------------------------------------------------- capture

  /**
   * Applies a provider payment entity. Idempotent: replays return ALREADY_CAPTURED.
   * Outcomes: CONFIRMED | RECONFIRMED | ALREADY_CAPTURED | LATE_CAPTURE_REFUND | AMOUNT_MISMATCH |
   * DUPLICATE_CAPTURE | NOT_CAPTURED | UNKNOWN_ORDER.
   */
  async function applyCaptured(entity, { source }) {
    if (!entity || entity.status !== 'captured') return { outcome: 'NOT_CAPTURED' };
    const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: entity.order_id } });
    if (!payment) {
      log.warn({ orderId: entity.order_id, source }, 'captured payment for unknown order');
      return { outcome: 'UNKNOWN_ORDER' };
    }
    if (entity.amount !== payment.amountPaise || entity.currency !== payment.currency) {
      await prisma.payment.updateMany({ where: { id: payment.id, amountMismatch: false }, data: { amountMismatch: true } });
      await recordAttempt(payment.id, entity.id, 'AMOUNT_MISMATCH');
      log.error({ paymentId: payment.id, bookingId: payment.bookingId, providerPaymentId: entity.id }, 'payment amount mismatch');
      return { outcome: 'AMOUNT_MISMATCH' };
    }
    const at = new Date(now());

    const result = await withTransaction(
      prisma,
      async (tx) => {
        await lockForTransaction(tx, ADVISORY_LOCK.BOOKING_SCHEDULE);
        const { count } = await tx.payment.updateMany({
          where: { id: payment.id, status: { in: ['CREATED', 'FAILED'] } },
          data: {
            status: 'CAPTURED',
            razorpayPaymentId: entity.id,
            capturedAt: at,
            feePaise: Number.isInteger(entity.fee) ? entity.fee : null,
            feeTaxPaise: Number.isInteger(entity.tax) ? entity.tax : null,
          },
        });
        if (count === 0) {
          const current = await tx.payment.findUnique({ where: { id: payment.id } });
          if (current.razorpayPaymentId === entity.id) return { outcome: 'ALREADY_CAPTURED' };
          await tx.paymentAttempt.create({
            data: { paymentId: payment.id, razorpayPaymentId: entity.id, status: 'DUPLICATE_CAPTURE' },
          });
          return { outcome: 'DUPLICATE_CAPTURE' };
        }
        if (!payment.bookingId) return { outcome: 'CONFIRMED' };
        const confirm = await confirmPaidTx(tx, payment.bookingId, at);
        if (confirm.outcome !== 'REFUND_REQUIRED') return { outcome: confirm.outcome === 'RECONFIRMED' ? 'RECONFIRMED' : 'CONFIRMED' };

        const fee = Number.isInteger(entity.fee) ? entity.fee : null;
        if (fee === null) return { outcome: 'LATE_CAPTURE_REFUND', pendingFee: true };
        await createRefundTx(tx, {
          payment: { ...payment, status: 'CAPTURED' },
          reason: 'LATE_CAPTURE',
          percent: 100,
          feePaise: fee,
          idempotencyKey: `refund:${payment.bookingId}:LATE_CAPTURE`,
        });
        return { outcome: 'LATE_CAPTURE_REFUND' };
      },
      TX_OPTIONS,
    );
    if (result.outcome === 'DUPLICATE_CAPTURE') {
      log.error({ paymentId: payment.id, providerPaymentId: entity.id }, 'second capture for one order; manual refund needed');
    }
    if (result.pendingFee) log.error({ paymentId: payment.id }, 'late capture without fee; refund needs manual review');
    log.info({ paymentId: payment.id, bookingId: payment.bookingId, outcome: result.outcome, source }, 'capture applied');
    return result;
  }

  async function recordAttempt(paymentId, providerPaymentId, status, errorCode = null, errorReason = null) {
    await prisma.paymentAttempt.create({
      data: { paymentId, razorpayPaymentId: providerPaymentId ?? null, status, errorCode, errorReason },
    });
  }

  /** Inserts a PENDING refund (intent). Returns null when the D-07 amount is zero. */
  async function createRefundTx(tx, { payment, reason, percent, feePaise, idempotencyKey, policyTier = null, hoursBeforeStart = null, requestedById = null, adminNote = null, amountPaise = null }) {
    const gross = amountPaise ?? Math.floor((payment.amountPaise * percent) / 100);
    const net = amountPaise ?? refundAmount({ paidPaise: payment.amountPaise, percent, feePaise });
    if (net <= 0) return null;
    const existing = await tx.refund.findUnique({ where: { idempotencyKey } });
    if (existing) return existing;
    return tx.refund.create({
      data: {
        paymentId: payment.id,
        bookingId: payment.bookingId,
        amountPaise: net,
        currency: payment.currency,
        reason,
        percent,
        grossPaise: gross,
        feeDeductedPaise: amountPaise ? 0 : gross - net,
        policyTier,
        hoursBeforeStart,
        idempotencyKey,
        requestedById,
        adminNote,
      },
    });
  }

  // ---------------------------------------------------------------- webhooks

  /** Verifies the signature over the raw bytes before parsing anything. */
  function verifyWebhookSignature(rawBody, signature) {
    if (!webhookSecret) throw notConfigured();
    if (!Buffer.isBuffer(rawBody) || typeof signature !== 'string') return false;
    return safeEqual(hmacSha256(webhookSecret, rawBody.toString('utf8')), signature);
  }

  async function handleWebhook({ rawBody, signature, eventId }) {
    if (!verifyWebhookSignature(rawBody, signature)) throw invalid('INVALID_SIGNATURE', 'Webhook signature is invalid');
    let event;
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw invalid('INVALID_PAYLOAD', 'Webhook body is not JSON');
    }
    const type = typeof event?.event === 'string' ? event.event : 'unknown';
    const paymentEntity = event?.payload?.payment?.entity;
    const refundEntity = event?.payload?.refund?.entity;
    const entityId = refundEntity?.id ?? paymentEntity?.id ?? event?.payload?.order?.entity?.id ?? null;
    // Razorpay sends x-razorpay-event-id; fall back to a body-derived id so dedupe still holds.
    const id = typeof eventId === 'string' && eventId ? eventId : `body:${hmacSha256('dedupe', rawBody.toString('utf8'))}`;

    let row;
    try {
      row = await prisma.webhookEvent.create({ data: { provider: PROVIDER, eventId: id, eventType: type, entityId } });
    } catch (err) {
      if (isUnique(err)) return { duplicate: true };
      throw err;
    }

    try {
      let result = { outcome: 'IGNORED' };
      if (type === 'payment.captured' || type === 'order.paid') {
        result = await applyCaptured(paymentEntity, { source: type });
      } else if (type === 'payment.failed') {
        result = await applyFailed(paymentEntity);
      } else if (type === 'refund.processed' || type === 'refund.failed') {
        result = await applyRefundStatus(refundEntity);
      }
      await prisma.webhookEvent.update({ where: { id: row.id }, data: { processedAt: new Date(now()) } });
      return { duplicate: false, ...result };
    } catch (err) {
      // Keep the row (so a replay is a no-op) but record why; reconcile() repairs the state.
      await prisma.webhookEvent.update({
        where: { id: row.id },
        data: { processingError: String(err?.code ?? err?.name ?? 'error').slice(0, 200) },
      });
      log.error({ eventId: id, type, err: err?.code ?? err?.name }, 'webhook processing failed');
      return { duplicate: false, outcome: 'ERROR' };
    }
  }

  async function applyFailed(entity) {
    if (!entity?.order_id) return { outcome: 'IGNORED' };
    const payment = await prisma.payment.findUnique({ where: { razorpayOrderId: entity.order_id } });
    if (!payment) return { outcome: 'UNKNOWN_ORDER' };
    // Never downgrade: a failed attempt is recorded; the Payment stays CREATED for a retry.
    await recordAttempt(
      payment.id,
      entity.id,
      'FAILED',
      typeof entity.error_code === 'string' ? entity.error_code.slice(0, 100) : null,
      typeof entity.error_reason === 'string' ? entity.error_reason.slice(0, 200) : null,
    );
    return { outcome: 'ATTEMPT_FAILED' };
  }

  async function applyRefundStatus(entity) {
    if (!entity?.id) return { outcome: 'IGNORED' };
    const status = entity.status === 'processed' ? 'PROCESSED' : entity.status === 'failed' ? 'FAILED' : null;
    let refund = await prisma.refund.findUnique({ where: { razorpayRefundId: entity.id } });
    if (!refund && typeof entity.receipt === 'string') {
      refund = (await prisma.refund.findMany({ where: { razorpayRefundId: null, status: { in: ['PENDING', 'PROCESSING'] } } }))
        .find((r) => refundReceipt(r.id) === entity.receipt) ?? null;
    }
    if (!refund) return { outcome: 'UNKNOWN_REFUND' };
    if (!status) return { outcome: 'IGNORED' };
    const { count } = await prisma.refund.updateMany({
      where: { id: refund.id, status: { in: ['PENDING', 'PROCESSING'] } },
      data: {
        status,
        razorpayRefundId: entity.id,
        processedAt: status === 'PROCESSED' ? new Date(now()) : null,
        failureReason: status === 'FAILED' ? 'provider_failed' : null,
      },
    });
    return { outcome: count ? `REFUND_${status}` : 'REFUND_ALREADY_FINAL' };
  }

  // ---------------------------------------------------------------- refunds

  /** Turns pending booking.cancelled outbox rows into Refund intents. */
  async function processCancellations() {
    const rows = await prisma.outboxEvent.findMany({
      where: { eventType: OUTBOX_EVENTS.CANCELLED, status: 'PENDING', availableAt: { lte: new Date(now()) } },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    let refunds = 0;
    for (const row of rows) {
      const created = await withTransaction(
        prisma,
        async (tx) => {
          const { count } = await tx.outboxEvent.updateMany({
            where: { id: row.id, status: 'PENDING' },
            data: { status: 'DISPATCHED', dispatchedAt: new Date(now()), attempts: { increment: 1 } },
          });
          if (count === 0) return false;
          const p = row.payload ?? {};
          const payment = await tx.payment.findUnique({ where: { bookingId: row.aggregateId } });
          if (!payment || payment.status !== 'CAPTURED' || !Number.isInteger(p.refundPercent) || p.refundPercent <= 0) return false;
          if (!Number.isInteger(payment.feePaise)) {
            await tx.outboxEvent.update({
              where: { id: row.id },
              data: { status: 'FAILED', lastError: 'fee_unknown' },
            });
            return false;
          }
          const reason = p.cancelledBy === 'CUSTOMER' ? 'CUSTOMER_TIER' : 'ASTROLOGER_CANCEL';
          const refund = await createRefundTx(tx, {
            payment,
            reason,
            percent: p.refundPercent,
            feePaise: payment.feePaise,
            idempotencyKey: `refund:${row.aggregateId}:${reason}`,
            policyTier: p.refundTierMinHours != null ? `${p.refundTierMinHours}h` : null,
            hoursBeforeStart: typeof p.hoursBefore === 'number' ? p.hoursBefore.toFixed(2) : null,
          });
          return Boolean(refund);
        },
        TX_OPTIONS,
      );
      if (created) refunds += 1;
    }
    return { cancellationsSeen: rows.length, refundsCreated: refunds };
  }

  /** Sends PENDING refunds to Razorpay. Unknown outcomes stay PROCESSING for reconcile(). */
  async function processRefunds() {
    if (!razorpay) return { sent: 0, skipped: 'not_configured' };
    const pending = await prisma.refund.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: BATCH });
    let sent = 0;
    let failed = 0;
    let unknown = 0;
    for (const r of pending) {
      const { count } = await prisma.refund.updateMany({
        where: { id: r.id, status: 'PENDING' },
        data: { status: 'PROCESSING', attempts: { increment: 1 } },
      });
      if (count === 0) continue;
      const payment = await prisma.payment.findUnique({ where: { id: r.paymentId } });
      try {
        const remote = await razorpay.createRefund({
          paymentId: payment.razorpayPaymentId,
          amountPaise: r.amountPaise,
          receipt: refundReceipt(r.id),
          notes: { refundId: r.id, bookingId: r.bookingId ?? '' },
        });
        await recordRemoteRefund(r.id, remote);
        sent += 1;
      } catch (err) {
        if (err instanceof RazorpayRejectedError) {
          await prisma.refund.updateMany({
            where: { id: r.id, status: 'PROCESSING' },
            data: { status: 'FAILED', failureReason: String(err.reason).slice(0, 200) },
          });
          log.error({ refundId: r.id, reason: err.reason }, 'refund rejected by provider');
          failed += 1;
        } else if (err instanceof RazorpayUnavailableError) {
          log.warn({ refundId: r.id, reason: err.reason }, 'refund outcome unknown; will reconcile');
          unknown += 1;
        } else {
          throw err;
        }
      }
    }
    return { sent, failed, unknown };
  }

  async function recordRemoteRefund(refundId, remote) {
    const status = remote.status === 'processed' ? 'PROCESSED' : remote.status === 'failed' ? 'FAILED' : 'PROCESSING';
    await prisma.refund.updateMany({
      where: { id: refundId, status: { in: ['PENDING', 'PROCESSING'] } },
      data: {
        razorpayRefundId: remote.id,
        status,
        processedAt: status === 'PROCESSED' ? new Date(now()) : null,
        failureReason: status === 'FAILED' ? 'provider_failed' : null,
      },
    });
  }

  // ---------------------------------------------------------------- reconciliation

  async function reconcile() {
    const out = { paymentsChecked: 0, paymentsCaptured: 0, refundsChecked: 0, refundsRecovered: 0, refundsRequeued: 0 };
    if (!razorpay) return { ...out, skipped: 'not_configured' };
    const cutoff = new Date(now() - STUCK_PAYMENT_MS);

    const stuck = await prisma.payment.findMany({ where: { status: 'CREATED', createdAt: { lte: cutoff } }, take: BATCH });
    for (const p of stuck) {
      out.paymentsChecked += 1;
      try {
        const { items } = await razorpay.fetchOrderPayments(p.razorpayOrderId);
        const captured = (items ?? []).find((i) => i.status === 'captured');
        if (captured) {
          const r = await applyCaptured(captured, { source: 'reconcile' });
          if (['CONFIRMED', 'RECONFIRMED', 'LATE_CAPTURE_REFUND'].includes(r.outcome)) out.paymentsCaptured += 1;
        }
      } catch (err) {
        if (!(err instanceof RazorpayUnavailableError || err instanceof RazorpayRejectedError)) throw err;
      }
    }

    const open = await prisma.refund.findMany({ where: { status: 'PROCESSING' }, take: BATCH });
    for (const r of open) {
      out.refundsChecked += 1;
      const payment = await prisma.payment.findUnique({ where: { id: r.paymentId } });
      try {
        const { items } = await razorpay.fetchPaymentRefunds(payment.razorpayPaymentId);
        const match = (items ?? []).find((i) => (r.razorpayRefundId ? i.id === r.razorpayRefundId : i.receipt === refundReceipt(r.id)));
        if (match) {
          await recordRemoteRefund(r.id, match);
          if (!r.razorpayRefundId) out.refundsRecovered += 1;
        } else if (!r.razorpayRefundId) {
          // Provider never saw it: safe to send again.
          await prisma.refund.updateMany({ where: { id: r.id, status: 'PROCESSING', razorpayRefundId: null }, data: { status: 'PENDING' } });
          out.refundsRequeued += 1;
        }
      } catch (err) {
        if (!(err instanceof RazorpayUnavailableError || err instanceof RazorpayRejectedError)) throw err;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- admin

  async function adminRefund(principal, paymentId, input, client = {}) {
    const { amountPaise, reason } = parseOrThrow(adminRefundSchema, input);
    const refund = await withTransaction(
      prisma,
      async (tx) => {
        const payment = await tx.payment.findUnique({ where: { id: paymentId } });
        if (!payment) throw notFound('Payment not found');
        if (payment.status !== 'CAPTURED') throw conflict('PAYMENT_NOT_CAPTURED', 'Payment is not captured');
        const agg = await tx.refund.aggregate({
          where: { paymentId, status: { not: 'FAILED' } },
          _sum: { amountPaise: true },
        });
        const remaining = payment.amountPaise - (agg._sum.amountPaise ?? 0);
        if (amountPaise > remaining) throw conflict('REFUND_EXCEEDS_CAPTURED', 'Refund exceeds the remaining captured amount');
        const created = await tx.refund.create({
          data: {
            paymentId,
            bookingId: payment.bookingId,
            amountPaise,
            currency: payment.currency,
            reason: 'ADMIN_OVERRIDE',
            grossPaise: amountPaise,
            feeDeductedPaise: 0,
            idempotencyKey: `refund:${paymentId}:ADMIN:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`,
            requestedById: principal.userId,
            adminNote: reason,
          },
        });
        await tx.adminAction.create({
          data: {
            actorId: principal.userId,
            action: 'REFUND_OVERRIDE',
            targetType: 'PAYMENT',
            targetId: paymentId,
            after: { refundId: created.id, amountPaise },
            reason,
          },
        });
        await recordAudit(tx, {
          event: AUDIT_EVENTS.ADMIN_REFUND_OVERRIDE,
          userId: principal.userId,
          ip: client.ip ?? null,
          userAgent: client.userAgent ?? null,
          metadata: { paymentId, refundId: created.id, amountPaise },
        });
        return created;
      },
      TX_OPTIONS,
    );
    return toRefundView(refund);
  }

  async function listRefunds(paymentId) {
    const payment = await prisma.payment.findUnique({ where: { id: paymentId }, select: { id: true } });
    if (!payment) throw notFound('Payment not found');
    const rows = await prisma.refund.findMany({ where: { paymentId }, orderBy: { createdAt: 'asc' } });
    return rows.map(toRefundView);
  }

  async function runMaintenance() {
    const cancellations = await processCancellations();
    const refunds = await processRefunds();
    const reconciliation = await reconcile();
    return { cancellations, refunds, reconciliation };
  }

  return {
    createOrder,
    verify,
    applyCaptured,
    handleWebhook,
    verifyWebhookSignature,
    processCancellations,
    processRefunds,
    reconcile,
    adminRefund,
    listRefunds,
    runMaintenance,
  };
}
