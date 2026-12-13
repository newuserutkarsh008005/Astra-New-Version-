// Database invariants against real PostgreSQL (ARCHITECTURE.md §5.4, Phase 2 acceptance).
// Every constraint is exercised through Prisma, the same path the services will use, and the
// failure is checked through the error mapper so the SQLSTATE and constraint name are pinned.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { classifyDbError, toDomainError } from '../../src/database/errors.js';
import { withTransaction } from '../../src/database/prisma.js';
import { ADVISORY_LOCK, lockForTransaction } from '../../src/database/locks.js';
import { needsDb } from '../helpers.js';
import {
  openPrisma, resetDb, createUser, createConfig, bookingData, capturedPayment, caught, BASE, HOUR, DAY,
} from './fixtures.js';

const violation = async (promise) => classifyDbError(await caught(() => promise));

describe('database integrity (real PostgreSQL)', needsDb, () => {
  const prisma = openPrisma();
  let customer;

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => {
    await resetDb(prisma);
    await createConfig(prisma, 1);
    customer = await createUser(prisma);
  });

  describe('users', () => {
    it('rejects a duplicate email and Google subject', async () => {
      const v = await violation(createUser(prisma, { email: customer.email }));
      assert.equal(v.sqlState, '23505');
      assert.equal(v.constraint, 'users_email_key');
      assert.equal((await violation(createUser(prisma, { googleSub: customer.googleSub }))).sqlState, '23505');
    });

    it('rejects an email that is not lower-cased', async () => {
      const v = await violation(createUser(prisma, { email: 'Mixed@Example.test' }));
      assert.deepEqual([v.sqlState, v.constraint], ['23514', 'users_email_lowercase']);
    });

    it('cannot delete a user who has a booking (financial history is kept)', async () => {
      await prisma.booking.create({ data: bookingData(customer.id) });
      const err = await caught(() => prisma.user.delete({ where: { id: customer.id } }));
      assert.equal(classifyDbError(err).sqlState, '23503');
      assert.equal(toDomainError(err).code, 'REFERENCE_CONFLICT');
    });

    it('cascades sessions when a user is deleted', async () => {
      const u = await createUser(prisma);
      await prisma.session.create({ data: { userId: u.id, expiresAt: new Date(Date.now() + DAY) } });
      await prisma.user.delete({ where: { id: u.id } });
      assert.equal(await prisma.session.count({ where: { userId: u.id } }), 0);
    });
  });

  describe('bookings and the slot exclusion (ADR 0005)', () => {
    it('rejects an overlapping active booking with 23P01 → SLOT_UNAVAILABLE', async () => {
      await prisma.booking.create({ data: bookingData(customer.id) });
      const err = await caught(() => prisma.booking.create({ data: bookingData(customer.id, new Date(BASE.getTime() + HOUR / 2)) }));
      assert.equal(classifyDbError(err).sqlState, '23P01');
      assert.equal(classifyDbError(err).constraint, 'booking_no_overlap');
      assert.equal(toDomainError(err).code, 'SLOT_UNAVAILABLE');
    });

    it('allows back-to-back bookings (half-open ranges)', async () => {
      await prisma.booking.create({ data: bookingData(customer.id) });
      await prisma.booking.create({ data: bookingData(customer.id, new Date(BASE.getTime() + HOUR)) });
    });

    it('frees the slot when a booking expires or is cancelled', async () => {
      const b = await prisma.booking.create({ data: bookingData(customer.id) });
      await prisma.booking.update({ where: { id: b.id }, data: { status: 'CANCELLED_BY_CUSTOMER', cancelledAt: new Date() } });
      const pending = { status: 'PENDING_PAYMENT', holdExpiresAt: new Date(BASE.getTime() - DAY) };
      const b2 = await prisma.booking.create({ data: bookingData(customer.id, BASE, pending) });
      await prisma.booking.update({ where: { id: b2.id }, data: { status: 'EXPIRED', expiredAt: new Date() } });
      await prisma.booking.create({ data: bookingData(customer.id) });
    });

    it('holds the slot of an open reschedule proposal', async () => {
      const proposed = new Date(BASE.getTime() + 2 * DAY);
      await prisma.booking.create({
        data: bookingData(customer.id, BASE, {
          proposedStartsAt: proposed,
          proposedEndsAt: new Date(proposed.getTime() + HOUR),
          proposalExpiresAt: new Date(BASE.getTime() - DAY),
        }),
      });
      const v = await violation(prisma.booking.create({ data: bookingData(customer.id, proposed) }));
      assert.equal(v.sqlState, '23P01');
    });

    it('rejects inverted times, a pending booking without a hold, and half a proposal', async () => {
      const inverted = bookingData(customer.id, BASE, { endsAt: new Date(BASE.getTime() - 1) });
      assert.equal((await violation(prisma.booking.create({ data: inverted }))).constraint, 'bookings_time_order');
      const noHold = bookingData(customer.id, BASE, { status: 'PENDING_PAYMENT' });
      assert.equal((await violation(prisma.booking.create({ data: noHold }))).constraint, 'bookings_hold_when_pending');
      const half = bookingData(customer.id, BASE, { proposedStartsAt: BASE });
      assert.equal((await violation(prisma.booking.create({ data: half }))).constraint, 'bookings_proposal_complete');
      const noShow = bookingData(customer.id, BASE, { noShowParty: 'CUSTOMER' });
      assert.equal((await violation(prisma.booking.create({ data: noShow }))).constraint, 'bookings_no_show_complete');
    });

    it('rejects a booking that references an unknown config version', async () => {
      const v = await violation(prisma.booking.create({ data: bookingData(customer.id, BASE, { configVersion: 99 }) }));
      assert.equal(v.sqlState, '23503');
    });

    it('lets exactly one of ten concurrent reservations of a slot succeed', async () => {
      const users = await Promise.all(Array.from({ length: 10 }, () => createUser(prisma)));
      const results = await Promise.allSettled(
        users.map((u) =>
          withTransaction(prisma, async (tx) => {
            // The booking service does the same (ADR 0005): without the lock, concurrent inserts
            // can deadlock inside the exclusion-constraint check and all fail.
            await lockForTransaction(tx, ADVISORY_LOCK.BOOKING_SCHEDULE);
            return tx.booking.create({ data: bookingData(u.id, BASE, { status: 'PENDING_PAYMENT', holdExpiresAt: new Date(Date.now() + 600_000) }) });
          }),
        ),
      );
      const ok = results.filter((r) => r.status === 'fulfilled');
      const failed = results.filter((r) => r.status === 'rejected');
      assert.equal(ok.length, 1);
      for (const f of failed) assert.equal(toDomainError(f.reason)?.code, 'SLOT_UNAVAILABLE');
    });

    it('holds the booking-schedule lock until the holding transaction ends', async () => {
      const order = [];
      let release;
      const gate = new Promise((r) => { release = r; });
      const first = withTransaction(prisma, async (tx) => {
        await lockForTransaction(tx, ADVISORY_LOCK.BOOKING_SCHEDULE);
        order.push('first locked');
        await gate;
        order.push('first done');
      });
      while (!order.includes('first locked')) await new Promise((r) => setTimeout(r, 5));
      const second = withTransaction(prisma, async (tx) => {
        await lockForTransaction(tx, ADVISORY_LOCK.BOOKING_SCHEDULE);
        order.push('second locked');
      });
      await new Promise((r) => setTimeout(r, 100));
      assert.deepEqual(order, ['first locked']);
      release();
      await Promise.all([first, second]);
      assert.deepEqual(order, ['first locked', 'first done', 'second locked']);
      await assert.rejects(() => lockForTransaction(prisma, 1), TypeError);
    });
  });

  describe('payments and refunds', () => {
    let booking;
    let payment;
    beforeEach(async () => {
      booking = await prisma.booking.create({ data: bookingData(customer.id) });
      payment = await capturedPayment(prisma, { customerId: customer.id, bookingId: booking.id, amountPaise: 100000 });
    });
    const refund = (amountPaise, extra = {}) =>
      prisma.refund.create({
        data: { paymentId: payment.id, bookingId: booking.id, amountPaise, reason: 'CUSTOMER_TIER', idempotencyKey: randomUUID(), ...extra },
      });

    it('rejects a duplicate Razorpay order id and a payment with the wrong target', async () => {
      const dup = prisma.payment.create({
        data: { purpose: 'BOOKING', bookingId: (await prisma.booking.create({ data: bookingData(customer.id, new Date(BASE.getTime() + DAY)) })).id, customerId: customer.id, amountPaise: 1, razorpayOrderId: payment.razorpayOrderId },
      });
      assert.equal((await violation(dup)).sqlState, '23505');
      const wrong = prisma.payment.create({
        data: { purpose: 'PACK', bookingId: null, customerId: customer.id, amountPaise: 1, razorpayOrderId: `order_${randomUUID()}` },
      });
      assert.equal((await violation(wrong)).constraint, 'payments_purpose_target');
    });

    it('rejects a captured payment without a provider payment id', async () => {
      const b = await prisma.booking.create({ data: bookingData(customer.id, new Date(BASE.getTime() + DAY)) });
      const v = await violation(
        prisma.payment.create({ data: { purpose: 'BOOKING', bookingId: b.id, customerId: customer.id, amountPaise: 5, status: 'CAPTURED', razorpayOrderId: `order_${randomUUID()}` } }),
      );
      assert.equal(v.constraint, 'payments_captured_has_provider_id');
    });

    it('keeps refunds within the captured amount; failed refunds do not count', async () => {
      await refund(60000);
      await refund(30000, { status: 'FAILED' });
      const v = await violation(refund(50000));
      assert.deepEqual([v.sqlState, v.constraint], ['23514', 'refunds_total_within_captured']);
      await refund(40000);
    });

    it('rejects refunds of an uncaptured payment and of another booking', async () => {
      const b = await prisma.booking.create({ data: bookingData(customer.id, new Date(BASE.getTime() + DAY)) });
      const created = await prisma.payment.create({
        data: { purpose: 'BOOKING', bookingId: b.id, customerId: customer.id, amountPaise: 100, razorpayOrderId: `order_${randomUUID()}` },
      });
      const v = await violation(prisma.refund.create({ data: { paymentId: created.id, amountPaise: 1, reason: 'CUSTOMER_TIER', idempotencyKey: randomUUID() } }));
      assert.equal(v.constraint, 'refunds_payment_captured');
      assert.equal((await violation(refund(1, { bookingId: b.id }))).constraint, 'refunds_booking_matches_payment');
    });

    it('rejects a reused refund idempotency key', async () => {
      const key = randomUUID();
      await refund(10, { idempotencyKey: key });
      assert.equal((await violation(refund(10, { idempotencyKey: key }))).sqlState, '23505');
    });

    it('serialises concurrent refunds so their total never exceeds the payment', async () => {
      const results = await Promise.allSettled(Array.from({ length: 8 }, () => withTransaction(prisma, () => refund(30000))));
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 3);
      const total = await prisma.refund.aggregate({ where: { paymentId: payment.id }, _sum: { amountPaise: true } });
      assert.equal(total._sum.amountPaise, 90000);
    });

    it('cannot delete a payment that has refunds', async () => {
      await refund(10);
      assert.equal((await violation(prisma.payment.delete({ where: { id: payment.id } }))).sqlState, '23503');
    });
  });

  describe('session credits (packs)', () => {
    let purchase;
    beforeEach(async () => {
      const pack = await prisma.pack.create({ data: { name: 'Three sessions', sessionCount: 3, pricePaise: 400000 } });
      purchase = await prisma.packPurchase.create({
        data: { customerId: customer.id, packId: pack.id, sessionCountSnapshot: 3, pricePaiseSnapshot: 400000, status: 'PAID' },
      });
    });
    const grant = (delta = 3) => prisma.creditLedgerEntry.create({ data: { customerId: customer.id, type: 'GRANTED', delta, packPurchaseId: purchase.id } });
    const use = (bookingId) => prisma.creditLedgerEntry.create({ data: { customerId: customer.id, type: 'USED', delta: -1, bookingId } });
    const balance = async () => (await prisma.creditBalance.findUnique({ where: { customerId: customer.id } }))?.balance;

    it('maintains the balance from the ledger', async () => {
      await grant(3);
      const b = await prisma.booking.create({ data: bookingData(customer.id, BASE, { paymentMethod: 'PACK_CREDIT' }) });
      await use(b.id);
      assert.equal(await balance(), 2);
      await prisma.creditLedgerEntry.create({ data: { customerId: customer.id, type: 'RETURNED', delta: 1, bookingId: b.id } });
      assert.equal(await balance(), 3);
    });

    it('grants a purchase once, and uses and returns a booking credit once', async () => {
      await grant();
      assert.equal((await violation(grant())).constraint, 'credit_ledger_one_grant_per_purchase');
      const b = await prisma.booking.create({ data: bookingData(customer.id) });
      await use(b.id);
      assert.equal((await violation(use(b.id))).constraint, 'credit_ledger_one_use_per_booking');
    });

    it('rejects a spend with no credit left', async () => {
      const b = await prisma.booking.create({ data: bookingData(customer.id) });
      const err = await caught(() => use(b.id));
      assert.equal(classifyDbError(err).constraint, 'credit_balances_nonneg');
    });

    it('rejects entries whose sign or reference does not match the type', async () => {
      const bad = prisma.creditLedgerEntry.create({ data: { customerId: customer.id, type: 'GRANTED', delta: -1, packPurchaseId: purchase.id } });
      assert.equal((await violation(bad)).constraint, 'credit_ledger_delta_matches_type');
      const noActor = prisma.creditLedgerEntry.create({ data: { customerId: customer.id, type: 'ADJUSTED', delta: 1 } });
      assert.equal((await violation(noActor)).constraint, 'credit_ledger_delta_matches_type');
    });

    it('is append-only', async () => {
      const entry = await grant();
      assert.equal((await violation(prisma.creditLedgerEntry.update({ where: { id: entry.id }, data: { delta: 9 } }))).sqlState, '55000');
      assert.equal((await violation(prisma.creditLedgerEntry.delete({ where: { id: entry.id } }))).sqlState, '55000');
      assert.equal(await balance(), 3);
    });

    it('lets exactly one of several concurrent spends take the last credit', async () => {
      await grant(3);
      const bookings = [];
      for (let i = 0; i < 6; i += 1) {
        bookings.push(await prisma.booking.create({ data: bookingData(customer.id, new Date(BASE.getTime() + i * DAY), { paymentMethod: 'PACK_CREDIT' }) }));
      }
      // Two credits are spent first, so one remains for six concurrent spenders.
      await use(bookings[0].id);
      await use(bookings[1].id);
      const results = await Promise.allSettled(bookings.slice(2).map((b) => withTransaction(prisma, () => use(b.id))));
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      for (const r of results.filter((x) => x.status === 'rejected')) {
        assert.equal(classifyDbError(r.reason)?.constraint, 'credit_balances_nonneg');
      }
      assert.equal(await balance(), 0);
    });
  });

  describe('other invariants', () => {
    it('allows one active block per slot and per day', async () => {
      const admin = await createUser(prisma, { role: 'ADMIN' });
      const block = (slotStart) => prisma.slotBlock.create({ data: { blockDate: day, slotStart, createdById: admin.id } });
      const day = new Date('2030-02-01T00:00:00Z');
      await block('14:00');
      assert.equal((await violation(block('14:00'))).constraint, 'slot_blocks_active_slot_key');
      assert.equal((await violation(block('25:00'))).constraint, 'slot_blocks_slot_start_format');
      await block(null);
      assert.equal((await violation(block(null))).constraint, 'slot_blocks_active_day_key');
    });

    it('rejects an invalid booking window in the admin config', async () => {
      const v = await violation(prisma.adminConfig.create({ data: { version: 2, slotTimes: [], refundPolicy: {}, sessionPricePaise: 1, windowStartDays: 5, windowEndDays: 5 } }));
      assert.equal(v.constraint, 'admin_configs_window_valid');
    });

    it('rejects a review rating outside 1–5 and a second review of a booking', async () => {
      const b = await prisma.booking.create({ data: bookingData(customer.id, BASE, { status: 'COMPLETED', completedAt: new Date() }) });
      const v = await violation(prisma.review.create({ data: { bookingId: b.id, customerId: customer.id, rating: 6 } }));
      assert.equal(v.constraint, 'reviews_rating_range');
      await prisma.review.create({ data: { bookingId: b.id, customerId: customer.id, rating: 5 } });
      assert.equal((await violation(prisma.review.create({ data: { bookingId: b.id, customerId: customer.id, rating: 4 } }))).sqlState, '23505');
    });

    it('requires a booking for booking-scoped consent and none for the owner agreement', async () => {
      const b = await prisma.booking.create({ data: bookingData(customer.id) });
      const consent = (scope, bookingId) => prisma.consentRecord.create({ data: { userId: customer.id, scope, bookingId, textVersion: 'v1' } });
      assert.equal((await violation(consent('OWNER_AGREEMENT', b.id))).constraint, 'consent_booking_scope');
      assert.equal((await violation(consent('TRANSCRIPTION', null))).constraint, 'consent_booking_scope');
      await consent('TRANSCRIPTION', b.id);
      await consent('OWNER_AGREEMENT', null);
      assert.equal((await violation(consent('OWNER_AGREEMENT', null))).constraint, 'consent_owner_agreement_key');
    });
  });
});
