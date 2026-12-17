// Bookings module service (BUSINESS-WORKFLOWS §4–7, D-20, D-21, R-BKG).
//
// Every write runs in one short transaction that first takes the schedule advisory lock and sweeps
// stale rows (expired holds and expired astrologer proposals), so the `booking_no_overlap`
// exclusion constraint only ever sees live ranges. The constraint is still the final guard: a race
// that slips past the checks becomes 409 SLOT_UNAVAILABLE through the global error mapping.
// No external call happens inside a transaction; side effects leave through outbox rows.
// Birth details are personal data: they are never logged and never put in an error or outbox row.
import { z } from 'zod';
import { AppError, badRequest, conflict, notFound } from '../../core/errors/app-error.js';
import { parseOrThrow } from '../../core/http/validate.js';
import { withTransaction } from '../../database/prisma.js';
import { ADVISORY_LOCK, lockForTransaction } from '../../database/locks.js';
import { AUDIT_EVENTS, recordAudit } from '../auth/index.js';
import { checkSlotTx, requireConfig } from '../availability/index.js';
import { toChartView } from '../customers/index.js';
import { assertTransition, hoursUntil, invalidTransition, proposalExpiry, refundFor } from './policy.js';
import { occupancy } from './occupancy.js';

const TX_OPTIONS = { timeoutMs: 10_000 };
const MINUTE_MS = 60 * 1000;

export const HISTORY_REASONS = Object.freeze({
  RESERVED: 'RESERVED',
  HOLD_EXPIRED: 'HOLD_EXPIRED',
  ABANDONED: 'ABANDONED',
  PROPOSAL_EXPIRED: 'PROPOSAL_EXPIRED',
  PROPOSAL_DECLINED: 'PROPOSAL_DECLINED',
  PAYMENT_CAPTURED: 'PAYMENT_CAPTURED',
  LATE_CAPTURE_RECONFIRMED: 'LATE_CAPTURE_RECONFIRMED',
  LATE_CAPTURE_SLOT_TAKEN: 'LATE_CAPTURE_SLOT_TAKEN',
  SLOT_ENDED: 'SLOT_ENDED',
});

export const OUTBOX_EVENTS = Object.freeze({
  CONFIRMED: 'booking.confirmed',
  CANCELLED: 'booking.cancelled',
  RESCHEDULED: 'booking.rescheduled',
  RESCHEDULE_PROPOSED: 'booking.reschedule_proposed',
});

// ---------------------------------------------------------------------------------------------
// Request schemas

const isoInstant = z.iso.datetime({ offset: true });
const reason = z.string().trim().min(1).max(500);

export const reserveSchema = z
  .object({
    startsAt: isoInstant,
    chartId: z.uuid(),
    serviceId: z.uuid().optional(),
    consent: z
      .object({ allow: z.boolean(), textVersion: z.string().trim().min(1).max(40) })
      .strict(),
  })
  .strict();

export const cancelSchema = z.object({ reason: reason.optional() }).strict();
export const adminCancelSchema = z.object({ reason }).strict();
export const rescheduleSchema = z.object({ startsAt: isoInstant }).strict();
export const proposeSchema = z.object({ startsAt: isoInstant, reason: reason.optional() }).strict();
export const bookingIdParams = z.object({ bookingId: z.uuid() }).strict();

const BOOKING_STATUSES = [
  'PENDING_PAYMENT', 'CONFIRMED', 'AWAITING_COMPLETION', 'COMPLETED', 'NO_SHOW_REPORTED', 'DISPUTED',
  'NO_SHOW_CUSTOMER', 'NO_SHOW_ASTROLOGER', 'EXPIRED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_ASTROLOGER',
  'CANCELLED_BY_ADMIN',
];

export const listQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().max(200).optional(),
    status: z.enum(BOOKING_STATUSES).optional(),
  })
  .strict();

// ---------------------------------------------------------------------------------------------
// Views

function proposalView(booking) {
  if (!booking.proposedStartsAt) return null;
  return {
    startsAt: booking.proposedStartsAt,
    endsAt: booking.proposedEndsAt,
    expiresAt: booking.proposalExpiresAt,
  };
}

const PAYMENT_ID = { payment: { select: { id: true } } };

/** What every party may see of a booking. Birth details are added only where the matrix allows. */
export function toBookingView(booking, { withChart = false } = {}) {
  const view = {
    id: booking.id,
    customerId: booking.customerId,
    chartId: booking.chartId,
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
    status: booking.status,
    holdExpiresAt: booking.holdExpiresAt,
    paymentMethod: booking.paymentMethod,
    pricePaise: booking.pricePaise,
    currency: booking.currency,
    serviceId: booking.serviceId ?? null,
    serviceName: booking.serviceName ?? null,
    serviceDurationMinutes: booking.serviceDurationMinutes ?? null,
    configVersion: booking.configVersion,
    rescheduleCount: booking.rescheduleCount,
    proposal: proposalView(booking),
    confirmedAt: booking.confirmedAt,
    expiredAt: booking.expiredAt,
    cancelledAt: booking.cancelledAt,
    cancellationReason: booking.cancellationReason,
    createdAt: booking.createdAt,
  };
  // Set only where the read loaded the payment (one payment per booking; null until checkout).
  if (booking.payment !== undefined) view.paymentId = booking.payment?.id ?? null;
  if (withChart) view.chartSnapshot = booking.chartSnapshot ?? null;
  return view;
}

// ---------------------------------------------------------------------------------------------
// Shared transaction steps

const CLEAR_PROPOSAL = { proposedStartsAt: null, proposedEndsAt: null, proposalExpiresAt: null, proposedById: null };

function history(tx, booking, toStatus, { actorType, actorId = null, reason = null }) {
  return tx.bookingStatusHistory.create({
    data: { bookingId: booking.id, fromStatus: booking.status, toStatus, actorType, actorId, reason },
  });
}

function outbox(tx, eventType, bookingId, payload) {
  return tx.outboxEvent.create({
    data: { eventType, aggregateType: 'BOOKING', aggregateId: bookingId, payload },
  });
}

/**
 * Moves a booking to `to`, guarded on its current status (and any `guard` fields), and writes the
 * history row. A guard miss means someone else changed the row first: 409 INVALID_STATUS_TRANSITION.
 */
async function transitionTx(tx, booking, to, { data = {}, guard = {}, actorType, actorId, reason }) {
  assertTransition(booking.status, to);
  const { count } = await tx.booking.updateMany({
    where: { id: booking.id, status: booking.status, ...guard },
    data: { status: to, ...data },
  });
  if (count !== 1) throw invalidTransition(booking.status, to);
  await history(tx, booking, to, { actorType, actorId, reason });
  return tx.booking.findUnique({ where: { id: booking.id } });
}

function cancelledPayload(booking, { status, actorType, refund }) {
  return {
    bookingId: booking.id,
    customerId: booking.customerId,
    status,
    cancelledBy: actorType,
    startsAt: booking.startsAt.toISOString(),
    pricePaise: booking.pricePaise,
    currency: booking.currency,
    refundPercent: refund.percent,
    refundTierMinHours: refund.minHours,
    hoursBefore: Math.round(refund.hoursBefore * 100) / 100,
  };
}

/**
 * Applies everything that has expired by `at`. Must run under the schedule lock, before any check
 * or write. Idempotent: running it twice changes nothing the second time.
 * @returns {Promise<{ expiredHolds: number, expiredProposals: number, slotsEnded: number }>}
 */
export async function sweepTx(tx, at) {
  const holds = await tx.booking.findMany({
    where: { status: 'PENDING_PAYMENT', holdExpiresAt: { lte: at } },
    select: { id: true, status: true },
  });
  let expiredHolds = 0;
  for (const hold of holds) {
    const { count } = await tx.booking.updateMany({
      where: { id: hold.id, status: 'PENDING_PAYMENT' },
      data: { status: 'EXPIRED', expiredAt: at },
    });
    if (count === 1) {
      expiredHolds += 1;
      await history(tx, hold, 'EXPIRED', { actorType: 'SYSTEM', reason: HISTORY_REASONS.HOLD_EXPIRED });
    }
  }

  const proposals = await tx.booking.findMany({
    where: { status: 'CONFIRMED', proposalExpiresAt: { lte: at } },
  });
  let expiredProposals = 0;
  for (const booking of proposals) {
    const { count } = await tx.booking.updateMany({
      where: { id: booking.id, status: 'CONFIRMED', proposalExpiresAt: { lte: at } },
      data: {
        status: 'CANCELLED_BY_ASTROLOGER',
        ...CLEAR_PROPOSAL,
        cancelledAt: at,
        cancellationReason: HISTORY_REASONS.PROPOSAL_EXPIRED,
      },
    });
    if (count !== 1) continue;
    expiredProposals += 1;
    await history(tx, booking, 'CANCELLED_BY_ASTROLOGER', {
      actorType: 'SYSTEM',
      reason: HISTORY_REASONS.PROPOSAL_EXPIRED,
    });
    const refund = refundFor({ actor: 'SYSTEM', policy: null, startsAt: booking.startsAt, at });
    await outbox(
      tx,
      OUTBOX_EVENTS.CANCELLED,
      booking.id,
      cancelledPayload(booking, { status: 'CANCELLED_BY_ASTROLOGER', actorType: 'SYSTEM', refund }),
    );
  }

  // Phase 7: a confirmed slot whose end has passed awaits completion (BUSINESS-WORKFLOWS §8).
  const ended = await tx.booking.findMany({
    where: { status: 'CONFIRMED', endsAt: { lte: at } },
    select: { id: true, status: true },
  });
  let slotsEnded = 0;
  for (const booking of ended) {
    const { count } = await tx.booking.updateMany({
      where: { id: booking.id, status: 'CONFIRMED', endsAt: { lte: at } },
      data: { status: 'AWAITING_COMPLETION' },
    });
    if (count !== 1) continue;
    slotsEnded += 1;
    await history(tx, booking, 'AWAITING_COMPLETION', { actorType: 'SYSTEM', reason: HISTORY_REASONS.SLOT_ENDED });
  }
  return { expiredHolds, expiredProposals, slotsEnded };
}

/**
 * Payment-capture hook for the payments module (Phase 6, ADR 0010). Call it inside the payments
 * transaction, after taking ADVISORY_LOCK.BOOKING_SCHEDULE, when a payment first becomes CAPTURED.
 *  - PENDING_PAYMENT (hold live or lapsed) or EXPIRED, slot still free and in the future
 *      -> CONFIRMED, history row, `booking.confirmed` outbox row.
 *  - slot taken, start passed, or booking cancelled -> no confirmation; the caller refunds 100 %
 *      (LATE_CAPTURE). A lapsed PENDING_PAYMENT hold is expired on the way.
 *  - already CONFIRMED or later -> ALREADY_CONFIRMED (idempotent).
 * @returns {Promise<{ outcome: 'CONFIRMED'|'RECONFIRMED'|'ALREADY_CONFIRMED'|'REFUND_REQUIRED', booking: any }>}
 */
export async function confirmPaidTx(tx, bookingId, at) {
  const booking = await tx.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw notFound('Booking not found');
  if (!['PENDING_PAYMENT', 'EXPIRED'].includes(booking.status)) {
    const cancelled = booking.status.startsWith('CANCELLED');
    return { outcome: cancelled ? 'REFUND_REQUIRED' : 'ALREADY_CONFIRMED', booking };
  }
  const lapsed = booking.status === 'EXPIRED' || (booking.holdExpiresAt && booking.holdExpiresAt <= at);
  const taken = await occupancy(tx, { from: booking.startsAt, to: booking.endsAt, at, ignoreBookingId: booking.id });
  const free = taken.length === 0 && booking.startsAt > at;

  if (!free) {
    if (booking.status === 'PENDING_PAYMENT') {
      const { count } = await tx.booking.updateMany({
        where: { id: booking.id, status: 'PENDING_PAYMENT' },
        data: { status: 'EXPIRED', expiredAt: at },
      });
      if (count === 1) {
        await history(tx, booking, 'EXPIRED', { actorType: 'SYSTEM', reason: HISTORY_REASONS.LATE_CAPTURE_SLOT_TAKEN });
      }
    }
    return { outcome: 'REFUND_REQUIRED', booking: await tx.booking.findUnique({ where: { id: booking.id } }) };
  }

  // EXPIRED is terminal in the lifecycle table; late capture is the one documented way back
  // (ADR 0010), still guarded on the current status and backed by booking_no_overlap.
  const { count } = await tx.booking.updateMany({
    where: { id: booking.id, status: booking.status },
    data: { status: 'CONFIRMED', confirmedAt: at, holdExpiresAt: null, expiredAt: null },
  });
  if (count !== 1) throw invalidTransition(booking.status, 'CONFIRMED');
  const reason = lapsed ? HISTORY_REASONS.LATE_CAPTURE_RECONFIRMED : HISTORY_REASONS.PAYMENT_CAPTURED;
  await history(tx, booking, 'CONFIRMED', { actorType: 'SYSTEM', reason });
  await outbox(tx, OUTBOX_EVENTS.CONFIRMED, booking.id, {
    bookingId: booking.id,
    customerId: booking.customerId,
    startsAt: booking.startsAt.toISOString(),
  });
  return {
    outcome: lapsed ? 'RECONFIRMED' : 'CONFIRMED',
    booking: await tx.booking.findUnique({ where: { id: booking.id } }),
  };
}

// ---------------------------------------------------------------------------------------------
// Pagination (keyset on startsAt desc, id desc; docs/api/CONVENTIONS.md)

function encodeCursor(booking) {
  return Buffer.from(JSON.stringify({ s: booking.startsAt.toISOString(), i: booking.id })).toString('base64url');
}

function decodeCursor(cursor) {
  try {
    const { s, i } = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const startsAt = new Date(s);
    if (typeof i !== 'string' || !/^[0-9a-f-]{36}$/i.test(i) || Number.isNaN(startsAt.getTime())) throw new Error();
    return { startsAt, id: i };
  } catch {
    throw badRequest('Invalid cursor');
  }
}

async function page(db, baseWhere, input, view) {
  const { limit, cursor, status } = parseOrThrow(listQuerySchema, input ?? {});
  const where = { ...baseWhere, ...(status ? { status } : {}) };
  if (cursor) {
    const after = decodeCursor(cursor);
    where.OR = [{ startsAt: { lt: after.startsAt } }, { startsAt: after.startsAt, id: { lt: after.id } }];
  }
  const rows = await db.booking.findMany({
    where,
    orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: PAYMENT_ID,
  });
  const items = rows.slice(0, limit);
  const nextCursor = rows.length > limit ? encodeCursor(items[items.length - 1]) : null;
  return { bookings: items.map(view), nextCursor };
}

// ---------------------------------------------------------------------------------------------
// Service

/**
 * @param {object} deps
 * @param {any} deps.prisma
 * @param {() => number} [deps.now]
 */
export function createBookingService({ prisma, now = Date.now }) {
  /** Runs `fn` in a transaction that holds the schedule lock and has swept stale rows first. */
  function scheduleTx(fn) {
    return withTransaction(
      prisma,
      async (tx) => {
        const at = new Date(now());
        await lockForTransaction(tx, ADVISORY_LOCK.BOOKING_SCHEDULE);
        await sweepTx(tx, at);
        return fn(tx, at);
      },
      TX_OPTIONS,
    );
  }

  async function ownBookingTx(tx, principal, bookingId) {
    const booking = await tx.booking.findFirst({ where: { id: bookingId, customerId: principal.userId } });
    if (!booking) throw notFound('Booking not found');
    return booking;
  }

  async function anyBookingTx(tx, bookingId) {
    const booking = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!booking) throw notFound('Booking not found');
    return booking;
  }

  /** §4.1: hold a slot for the customer at the server's price, pending payment (Phase 6). */
  async function reserve(principal, input, client = {}) {
    const body = parseOrThrow(reserveSchema, input);
    const startsAt = new Date(body.startsAt);

    const booking = await scheduleTx(async (tx, at) => {
      const config = await requireConfig(tx);
      const slot = await checkSlotTx(tx, { config, startsAt, at, occupancy });

      // One live hold per customer, so nobody can sit on every open slot with unpaid holds.
      const openHold = await tx.booking.findFirst({
        where: { customerId: principal.userId, status: 'PENDING_PAYMENT' },
        select: { id: true },
      });
      if (openHold) {
        throw conflict('ACTIVE_HOLD_EXISTS', 'Finish or cancel your other pending booking first', {
          bookingId: openHold.id,
        });
      }

      // Lock the chart row so it cannot be deleted between the snapshot and the insert.
      const owned = await tx.$queryRaw`
        SELECT id FROM birth_charts WHERE id = ${body.chartId}::uuid AND "customerId" = ${principal.userId}::uuid
        FOR SHARE`;
      if (owned.length !== 1) throw notFound('Birth chart not found');
      const chart = await tx.birthChart.findUnique({ where: { id: body.chartId } });

      // ADR 0016: a chosen service sets the price and is snapshotted. FOR SHARE keeps it from being
      // edited or deactivated between this check and the insert. No service = legacy flat price.
      let service = null;
      if (body.serviceId) {
        const rows = await tx.$queryRaw`
          SELECT id, name, "durationMinutes", "pricePaise", currency, active FROM services
          WHERE id = ${body.serviceId}::uuid FOR SHARE`;
        service = rows[0];
        if (!service) throw notFound('Service not found');
        if (!service.active) throw conflict('SERVICE_INACTIVE', 'This service is no longer offered');
        const slotMinutes = Math.round((slot.endsAt - slot.startsAt) / MINUTE_MS);
        if (service.durationMinutes > slotMinutes) {
          throw badRequest('Service does not fit in this slot', { slotMinutes, durationMinutes: service.durationMinutes });
        }
      }

      const created = await tx.booking.create({
        data: {
          customerId: principal.userId,
          chartId: chart.id,
          chartSnapshot: JSON.parse(JSON.stringify(toChartView(chart))),
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          status: 'PENDING_PAYMENT',
          holdExpiresAt: new Date(at.getTime() + config.holdMinutes * MINUTE_MS),
          paymentMethod: 'RAZORPAY',
          pricePaise: service ? service.pricePaise : config.sessionPricePaise,
          currency: service ? service.currency : config.currency,
          ...(service && {
            serviceId: service.id,
            serviceName: service.name,
            serviceDurationMinutes: service.durationMinutes,
          }),
          configVersion: config.version,
        },
      });
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: created.id,
          fromStatus: null,
          toStatus: 'PENDING_PAYMENT',
          actorType: 'CUSTOMER',
          actorId: principal.userId,
          reason: HISTORY_REASONS.RESERVED,
        },
      });
      if (body.consent.allow) {
        await tx.consentRecord.createMany({
          data: ['TRANSCRIPTION', 'AI_PROCESSING'].map((scope) => ({
            userId: principal.userId,
            bookingId: created.id,
            scope,
            textVersion: body.consent.textVersion,
            givenAt: at,
            ip: client.ip ?? null,
            userAgent: client.userAgent ?? null,
          })),
        });
      }
      return created;
    });
    return toBookingView(booking, { withChart: true });
  }

  async function listMine(principal, query) {
    return page(prisma, { customerId: principal.userId }, query, (b) => toBookingView(b));
  }

  async function getMine(principal, bookingId) {
    const booking = await prisma.booking.findFirst({ where: { id: bookingId, customerId: principal.userId }, include: PAYMENT_ID });
    if (!booking) throw notFound('Booking not found');
    return toBookingView(booking, { withChart: true });
  }

  /** The customer gives up an unpaid hold. Repeating it on an expired hold is a no-op. */
  async function abandon(principal, bookingId) {
    const booking = await scheduleTx(async (tx, at) => {
      const current = await ownBookingTx(tx, principal, bookingId);
      if (current.status === 'EXPIRED') return current;
      return transitionTx(tx, current, 'EXPIRED', {
        data: { expiredAt: at },
        actorType: 'CUSTOMER',
        actorId: principal.userId,
        reason: HISTORY_REASONS.ABANDONED,
      });
    });
    return toBookingView(booking);
  }

  /** §6: cancel a confirmed booking. The refund tier is recorded; Phase 6 executes the refund. */
  async function cancelTx(tx, current, { actorType, actorId, reasonText, at }) {
    const status = { CUSTOMER: 'CANCELLED_BY_CUSTOMER', ASTROLOGER: 'CANCELLED_BY_ASTROLOGER', ADMIN: 'CANCELLED_BY_ADMIN' }[actorType];
    let policy = null;
    if (actorType === 'CUSTOMER') {
      const config = await tx.adminConfig.findUnique({ where: { version: current.configVersion } });
      policy = config.refundPolicy;
    }
    const refund = refundFor({ actor: actorType, policy, startsAt: current.startsAt, at });
    const updated = await transitionTx(tx, current, status, {
      data: { ...CLEAR_PROPOSAL, cancelledAt: at, cancellationReason: reasonText ?? null },
      actorType,
      actorId,
      reason: reasonText ?? null,
    });
    // A held payment-less booking has nothing to refund; only confirmed ones reach Phase 6.
    if (current.status === 'CONFIRMED') {
      await outbox(tx, OUTBOX_EVENTS.CANCELLED, current.id, cancelledPayload(current, { status, actorType, refund }));
    }
    return { updated, refund };
  }

  async function cancelAsCustomer(principal, bookingId, input) {
    const { reason: reasonText } = parseOrThrow(cancelSchema, input ?? {});
    const { updated, refund } = await scheduleTx(async (tx, at) => {
      const current = await ownBookingTx(tx, principal, bookingId);
      if (current.status !== 'CONFIRMED') throw invalidTransition(current.status, 'CANCELLED_BY_CUSTOMER');
      return cancelTx(tx, current, { actorType: 'CUSTOMER', actorId: principal.userId, reasonText, at });
    });
    return { ...toBookingView(updated), refundPercent: refund.percent };
  }

  async function cancelAsAstrologer(principal, bookingId, input) {
    const { reason: reasonText } = parseOrThrow(cancelSchema, input ?? {});
    const { updated, refund } = await scheduleTx(async (tx, at) => {
      const current = await anyBookingTx(tx, bookingId);
      if (current.status !== 'CONFIRMED') throw invalidTransition(current.status, 'CANCELLED_BY_ASTROLOGER');
      return cancelTx(tx, current, { actorType: 'ASTROLOGER', actorId: principal.userId, reasonText, at });
    });
    return { ...toBookingView(updated), refundPercent: refund.percent };
  }

  async function cancelAsAdmin(principal, bookingId, input, client = {}) {
    const { reason: reasonText } = parseOrThrow(adminCancelSchema, input ?? {});
    const { updated, refund } = await scheduleTx(async (tx, at) => {
      const current = await anyBookingTx(tx, bookingId);
      const result = await cancelTx(tx, current, { actorType: 'ADMIN', actorId: principal.userId, reasonText, at });
      await tx.adminAction.create({
        data: {
          actorId: principal.userId,
          action: 'BOOKING_CANCELLED',
          targetType: 'BOOKING',
          targetId: current.id,
          before: { status: current.status },
          after: { status: result.updated.status, refundPercent: result.refund.percent },
          reason: reasonText,
        },
      });
      await recordAudit(tx, {
        event: AUDIT_EVENTS.ADMIN_BOOKING_ACCESS,
        userId: principal.userId,
        ip: client.ip,
        userAgent: client.userAgent,
        metadata: { bookingId: current.id, action: 'CANCEL' },
      });
      return result;
    });
    return { ...toBookingView(updated), refundPercent: refund.percent };
  }

  /** §7 / D-21: one free customer reschedule, at least `rescheduleMinHours` before the start. */
  async function reschedule(principal, bookingId, input) {
    const body = parseOrThrow(rescheduleSchema, input);
    const startsAt = new Date(body.startsAt);
    const booking = await scheduleTx(async (tx, at) => {
      const current = await ownBookingTx(tx, principal, bookingId);
      if (current.status !== 'CONFIRMED') {
        throw conflict('NOT_RESCHEDULABLE', `A ${current.status} booking cannot be rescheduled`);
      }
      if (current.proposedStartsAt) {
        throw conflict('PROPOSAL_PENDING', 'Accept or decline the astrologer’s proposed time first');
      }
      if (current.rescheduleCount >= 1) {
        throw conflict('RESCHEDULE_LIMIT_REACHED', 'This booking has already been rescheduled once');
      }
      const config = await requireConfig(tx);
      if (hoursUntil(current.startsAt, at) < config.rescheduleMinHours) {
        throw new AppError({
          statusCode: 422,
          code: 'RESCHEDULE_TOO_LATE',
          message: `Bookings can be rescheduled up to ${config.rescheduleMinHours} hours before the start`,
          details: { minHours: config.rescheduleMinHours },
        });
      }
      if (startsAt.getTime() === current.startsAt.getTime()) {
        throw conflict('SAME_SLOT', 'The booking is already at that time');
      }
      const slot = await checkSlotTx(tx, { config, startsAt, at, occupancy, ignoreBookingId: current.id });
      const { count } = await tx.booking.updateMany({
        where: { id: current.id, status: 'CONFIRMED', rescheduleCount: current.rescheduleCount, proposedStartsAt: null },
        data: { startsAt: slot.startsAt, endsAt: slot.endsAt, rescheduleCount: { increment: 1 } },
      });
      if (count !== 1) throw conflict('CONCURRENT_UPDATE', 'The booking changed; reload and try again');
      await history(tx, current, 'CONFIRMED', { actorType: 'CUSTOMER', actorId: principal.userId, reason: 'RESCHEDULED' });
      await outbox(tx, OUTBOX_EVENTS.RESCHEDULED, current.id, {
        bookingId: current.id,
        customerId: current.customerId,
        by: 'CUSTOMER',
        fromStartsAt: current.startsAt.toISOString(),
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
      });
      return tx.booking.findUnique({ where: { id: current.id } });
    });
    return toBookingView(booking);
  }

  /** D-21: the astrologer proposes a new time; the proposed slot is held until the customer answers. */
  async function propose(principal, bookingId, input) {
    const body = parseOrThrow(proposeSchema, input);
    const startsAt = new Date(body.startsAt);
    const booking = await scheduleTx(async (tx, at) => {
      const current = await anyBookingTx(tx, bookingId);
      if (current.status !== 'CONFIRMED') {
        throw conflict('NOT_RESCHEDULABLE', `A ${current.status} booking cannot be rescheduled`);
      }
      if (current.proposedStartsAt) throw conflict('PROPOSAL_PENDING', 'This booking already has an open proposal');
      if (startsAt.getTime() === current.startsAt.getTime()) {
        throw conflict('SAME_SLOT', 'The booking is already at that time');
      }
      const expiresAt = proposalExpiry(current.startsAt, at);
      if (expiresAt <= at) {
        throw new AppError({
          statusCode: 422,
          code: 'RESCHEDULE_TOO_LATE',
          message: 'A new time can be proposed only more than 24 hours before the start; cancel instead',
        });
      }
      const config = await requireConfig(tx);
      const slot = await checkSlotTx(tx, { config, startsAt, at, occupancy, ignoreBookingId: current.id });
      const { count } = await tx.booking.updateMany({
        where: { id: current.id, status: 'CONFIRMED', proposedStartsAt: null },
        data: {
          proposedStartsAt: slot.startsAt,
          proposedEndsAt: slot.endsAt,
          proposalExpiresAt: expiresAt,
          proposedById: principal.userId,
        },
      });
      if (count !== 1) throw conflict('CONCURRENT_UPDATE', 'The booking changed; reload and try again');
      await history(tx, current, 'CONFIRMED', {
        actorType: 'ASTROLOGER',
        actorId: principal.userId,
        reason: body.reason ? `RESCHEDULE_PROPOSED: ${body.reason}` : 'RESCHEDULE_PROPOSED',
      });
      await outbox(tx, OUTBOX_EVENTS.RESCHEDULE_PROPOSED, current.id, {
        bookingId: current.id,
        customerId: current.customerId,
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      });
      return tx.booking.findUnique({ where: { id: current.id } });
    });
    return toBookingView(booking);
  }

  /** The customer accepts the proposal: the booking moves; the free reschedule is not used up. */
  async function acceptProposal(principal, bookingId) {
    const booking = await scheduleTx(async (tx) => {
      const current = await ownBookingTx(tx, principal, bookingId);
      if (current.status !== 'CONFIRMED' || !current.proposedStartsAt) {
        throw conflict('NO_OPEN_PROPOSAL', 'This booking has no open proposal');
      }
      const { count } = await tx.booking.updateMany({
        where: { id: current.id, status: 'CONFIRMED', proposedStartsAt: current.proposedStartsAt },
        data: { startsAt: current.proposedStartsAt, endsAt: current.proposedEndsAt, ...CLEAR_PROPOSAL },
      });
      if (count !== 1) throw conflict('CONCURRENT_UPDATE', 'The booking changed; reload and try again');
      await history(tx, current, 'CONFIRMED', { actorType: 'CUSTOMER', actorId: principal.userId, reason: 'PROPOSAL_ACCEPTED' });
      await outbox(tx, OUTBOX_EVENTS.RESCHEDULED, current.id, {
        bookingId: current.id,
        customerId: current.customerId,
        by: 'ASTROLOGER',
        fromStartsAt: current.startsAt.toISOString(),
        startsAt: current.proposedStartsAt.toISOString(),
        endsAt: current.proposedEndsAt.toISOString(),
      });
      return tx.booking.findUnique({ where: { id: current.id } });
    });
    return toBookingView(booking);
  }

  /** Declining cancels the booking as the astrologer's cancellation, with a full refund (D-21). */
  async function declineProposal(principal, bookingId) {
    const { updated, refund } = await scheduleTx(async (tx, at) => {
      const current = await ownBookingTx(tx, principal, bookingId);
      if (current.status !== 'CONFIRMED' || !current.proposedStartsAt) {
        throw conflict('NO_OPEN_PROPOSAL', 'This booking has no open proposal');
      }
      const refund = refundFor({ actor: 'ASTROLOGER', policy: null, startsAt: current.startsAt, at });
      const updated = await transitionTx(tx, current, 'CANCELLED_BY_ASTROLOGER', {
        data: { ...CLEAR_PROPOSAL, cancelledAt: at, cancellationReason: HISTORY_REASONS.PROPOSAL_DECLINED },
        guard: { proposedStartsAt: current.proposedStartsAt },
        actorType: 'CUSTOMER',
        actorId: principal.userId,
        reason: HISTORY_REASONS.PROPOSAL_DECLINED,
      });
      await outbox(
        tx,
        OUTBOX_EVENTS.CANCELLED,
        current.id,
        cancelledPayload(current, { status: 'CANCELLED_BY_ASTROLOGER', actorType: 'CUSTOMER', refund }),
      );
      return { updated, refund };
    });
    return { ...toBookingView(updated), refundPercent: refund.percent };
  }

  /** ASTRA has one astrologer, so every booking is assigned to them (permission matrix). */
  async function listForAstrologer(principal, query) {
    return page(prisma, {}, query, (b) => toBookingView(b, { withChart: true }));
  }

  async function getForAstrologer(principal, bookingId) {
    const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: PAYMENT_ID });
    if (!booking) throw notFound('Booking not found');
    return toBookingView(booking, { withChart: true });
  }

  /** Admin views are audited; the list leaves out birth details. */
  async function listForAdmin(principal, query, client = {}) {
    const result = await page(prisma, {}, query, (b) => toBookingView(b));
    await recordAudit(prisma, {
      event: AUDIT_EVENTS.ADMIN_BOOKING_ACCESS,
      userId: principal.userId,
      ip: client.ip,
      userAgent: client.userAgent,
      metadata: { action: 'LIST', count: result.bookings.length },
    });
    return result;
  }

  async function getForAdmin(principal, bookingId, client = {}) {
    const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: PAYMENT_ID });
    if (!booking) throw notFound('Booking not found');
    await recordAudit(prisma, {
      event: AUDIT_EVENTS.ADMIN_BOOKING_ACCESS,
      userId: principal.userId,
      ip: client.ip,
      userAgent: client.userAgent,
      metadata: { action: 'VIEW', bookingId },
    });
    return toBookingView(booking, { withChart: true });
  }

  /** Maintenance sweep (stand-in for the Phase 7 pg-boss job). */
  async function runMaintenance() {
    return withTransaction(
      prisma,
      async (tx) => {
        await lockForTransaction(tx, ADVISORY_LOCK.BOOKING_SCHEDULE);
        return sweepTx(tx, new Date(now()));
      },
      TX_OPTIONS,
    );
  }

  return {
    reserve,
    listMine,
    getMine,
    abandon,
    cancelAsCustomer,
    cancelAsAstrologer,
    cancelAsAdmin,
    reschedule,
    propose,
    acceptProposal,
    declineProposal,
    listForAstrologer,
    getForAstrologer,
    listForAdmin,
    getForAdmin,
    runMaintenance,
  };
}
