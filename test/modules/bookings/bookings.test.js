// Booking reservation, holds, cancellation, rescheduling, proposals, access control and the
// maintenance trigger (Phase 5). HTTP tests use the real clock with dates inside the booking window;
// time-travel tests drive the service directly with an injected clock.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { createBookingService, MAINTENANCE_PATH, MAINTENANCE_HEADER } from '../../../src/modules/bookings/index.js';
import { localDate, zonedToUtc } from '../../../src/modules/availability/index.js';
import { addDays } from '../../../src/modules/availability/time.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb, createConfig, createUser, bookingData, caught, BASE, DAY, HOUR } from '../../database/fixtures.js';
import { signIn } from '../sign-in.js';

const TZ = 'Asia/Kolkata';
const ADMIN = 'admin@example.test';
const ASTRO = 'astro@example.test';
const MINUTE = 60 * 1000;
const CONSENT = { allow: true, textVersion: 'v1' };

const createChart = (prisma, customerId) =>
  prisma.birthChart.create({
    data: { customerId, label: 'Me', fullName: 'Test Person', dateOfBirth: new Date('1990-05-17'), placeText: 'Testpur', birthTimeUnknown: true },
  });

/** A slot start (UTC ISO string) `days` local days from today, at a configured IST slot time. */
const slotAt = (days, time = '14:00') => zonedToUtc(addDays(localDate(new Date(), TZ), days), time, TZ).toISOString();

describe('bookings API', needsDb, () => {
  const prisma = openPrisma();
  const config = testConfig({ ADMIN_EMAILS: ADMIN, ASTROLOGER_EMAILS: ASTRO });

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => {
    await resetDb(prisma);
    await createConfig(prisma);
  });

  function build(cfg = config) {
    const app = createApp({ config: cfg, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now });
    return request(app);
  }

  async function customerWithChart() {
    const who = await signIn(prisma, config);
    const chart = await createChart(prisma, who.user.id);
    return { ...who, chart };
  }

  it('reserves a slot as a 10-minute PENDING_PAYMENT hold with a chart snapshot and consent', async () => {
    const app = build();
    const c = await customerWithChart();
    const startsAt = slotAt(3);
    const before = Date.now();
    const res = await app.post('/api/v1/bookings').set(c.auth).send({ startsAt, chartId: c.chart.id, consent: CONSENT });
    assert.equal(res.status, 201);
    const b = res.body.data;
    assert.equal(b.status, 'PENDING_PAYMENT');
    assert.equal(b.startsAt, startsAt);
    assert.equal(new Date(b.endsAt) - new Date(b.startsAt), HOUR);
    assert.equal(b.pricePaise, 150000);
    assert.equal(b.paymentMethod, 'RAZORPAY');
    assert.equal(b.configVersion, 1);
    assert.equal(b.chartSnapshot.fullName, 'Test Person');
    const hold = new Date(b.holdExpiresAt).getTime();
    assert.ok(hold >= before + 10 * MINUTE - 1000 && hold <= Date.now() + 10 * MINUTE + 1000);

    const consents = await prisma.consentRecord.findMany({ where: { userId: c.user.id } });
    assert.deepEqual(consents.map((r) => r.scope).sort(), ['AI_PROCESSING', 'TRANSCRIPTION']);
    const hist = await prisma.bookingStatusHistory.findMany({ where: { bookingId: b.id } });
    assert.equal(hist.length, 1);
    assert.equal(hist[0].toStatus, 'PENDING_PAYMENT');

    const mine = await app.get(`/api/v1/bookings/${b.id}`).set(c.auth);
    assert.equal(mine.status, 200);
    const list = await app.get('/api/v1/bookings').set(c.auth);
    assert.equal(list.body.data.length, 1);
    assert.equal(list.body.meta.nextCursor, null);
  });

  it('records no consent when the customer declines', async () => {
    const c = await customerWithChart();
    const res = await build()
      .post('/api/v1/bookings')
      .set(c.auth)
      .send({ startsAt: slotAt(3), chartId: c.chart.id, consent: { allow: false, textVersion: 'v1' } });
    assert.equal(res.status, 201);
    assert.equal(await prisma.consentRecord.count(), 0);
  });

  it('gives a slot to exactly one of ten concurrent customers', async () => {
    const app = build();
    const customers = await Promise.all(Array.from({ length: 10 }, () => customerWithChart()));
    const startsAt = slotAt(4, '16:00');
    const results = await Promise.all(
      customers.map((c) => app.post('/api/v1/bookings').set(c.auth).send({ startsAt, chartId: c.chart.id, consent: CONSENT })),
    );
    const statuses = results.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 201).length, 1, `statuses: ${statuses}`);
    for (const r of results.filter((x) => x.status !== 201)) {
      assert.equal(r.status, 409);
      assert.equal(r.body.error.code, 'SLOT_UNAVAILABLE');
    }
    assert.equal(await prisma.booking.count(), 1);
  });

  it('allows one open hold per customer and rejects bad slots and foreign charts', async () => {
    const app = build();
    const c = await customerWithChart();
    const other = await customerWithChart();
    const first = await app.post('/api/v1/bookings').set(c.auth).send({ startsAt: slotAt(3), chartId: c.chart.id, consent: CONSENT });
    assert.equal(first.status, 201);

    const second = await app.post('/api/v1/bookings').set(c.auth).send({ startsAt: slotAt(5), chartId: c.chart.id, consent: CONSENT });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'ACTIVE_HOLD_EXISTS');
    assert.equal(second.body.error.details.bookingId, first.body.data.id);

    const send = (startsAt, chartId = other.chart.id) =>
      app.post('/api/v1/bookings').set(other.auth).send({ startsAt, chartId, consent: CONSENT });
    for (const days of [0, 1, 31]) {
      const res = await send(slotAt(days));
      assert.equal(res.status, 422, `day +${days}`);
      assert.equal(res.body.error.code, 'OUTSIDE_BOOKING_WINDOW');
    }
    const offSlot = await send(slotAt(3, '15:00'));
    assert.equal(offSlot.status, 422);
    const noOffset = await send('2030-01-15T14:00:00');
    assert.equal(noOffset.status, 422);
    const foreign = await send(slotAt(6), c.chart.id);
    assert.equal(foreign.status, 404);
    const taken = await send(slotAt(3));
    assert.equal(taken.status, 409);
    assert.equal(taken.body.error.code, 'SLOT_UNAVAILABLE');
  });

  it('abandons a hold idempotently and frees the slot', async () => {
    const app = build();
    const c = await customerWithChart();
    const other = await customerWithChart();
    const startsAt = slotAt(3);
    const held = await app.post('/api/v1/bookings').set(c.auth).send({ startsAt, chartId: c.chart.id, consent: CONSENT });
    const id = held.body.data.id;
    const a1 = await app.post(`/api/v1/bookings/${id}/abandon`).set(c.auth);
    assert.equal(a1.status, 200);
    assert.equal(a1.body.data.status, 'EXPIRED');
    const a2 = await app.post(`/api/v1/bookings/${id}/abandon`).set(c.auth);
    assert.equal(a2.status, 200);
    assert.equal(a2.body.data.status, 'EXPIRED');
    assert.equal(await prisma.bookingStatusHistory.count({ where: { bookingId: id } }), 2);

    const taken = await app.post('/api/v1/bookings').set(other.auth).send({ startsAt, chartId: other.chart.id, consent: CONSENT });
    assert.equal(taken.status, 201);
  });

  it('rejects cancelling a hold that is not confirmed', async () => {
    const app = build();
    const c = await customerWithChart();
    const held = await app.post('/api/v1/bookings').set(c.auth).send({ startsAt: slotAt(3), chartId: c.chart.id, consent: CONSENT });
    const res = await app.post(`/api/v1/bookings/${held.body.data.id}/cancel`).set(c.auth).send({});
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'INVALID_STATUS_TRANSITION');
  });

  it('enforces authentication, roles and ownership on every booking route group', async () => {
    const app = build();
    const c = await customerWithChart();
    const stranger = await customerWithChart();
    const astro = await signIn(prisma, config, { email: ASTRO });
    const admin = await signIn(prisma, config, { email: ADMIN });
    const booking = await prisma.booking.create({ data: bookingData(c.user.id, new Date(slotAt(3))) });

    for (const path of ['/api/v1/bookings', '/api/v1/astrologer/bookings', '/api/v1/admin/bookings']) {
      assert.equal((await app.get(path)).status, 401, path);
    }
    assert.equal((await app.get('/api/v1/astrologer/bookings').set(c.auth)).status, 403);
    assert.equal((await app.get('/api/v1/admin/bookings').set(c.auth)).status, 403);
    assert.equal((await app.get('/api/v1/admin/bookings').set(astro.auth)).status, 403);
    assert.equal((await app.get('/api/v1/bookings').set(admin.auth)).status, 403);

    // Another customer's booking does not exist for them.
    for (const [method, suffix, body] of [['get', '', undefined], ['post', '/cancel', {}], ['post', '/abandon', {}], ['post', '/reschedule', { startsAt: slotAt(5) }]]) {
      const req = app[method](`/api/v1/bookings/${booking.id}${suffix}`).set(stranger.auth);
      const res = body ? await req.send(body) : await req;
      assert.equal(res.status, 404, `${method} ${suffix}`);
    }
    const bad = await app.get('/api/v1/bookings/not-a-uuid').set(c.auth);
    assert.equal(bad.status, 422);

    const astroView = await app.get(`/api/v1/astrologer/bookings/${booking.id}`).set(astro.auth);
    assert.equal(astroView.status, 200);
    const astroList = await app.get('/api/v1/astrologer/bookings').set(astro.auth);
    assert.equal(astroList.body.data.length, 1);
  });

  it('audits admin reads and cancellations and requires a reason', async () => {
    const app = build();
    const c = await customerWithChart();
    const admin = await signIn(prisma, config, { email: ADMIN });
    const booking = await prisma.booking.create({ data: bookingData(c.user.id, new Date(slotAt(3))) });

    const list = await app.get('/api/v1/admin/bookings').set(admin.auth);
    assert.equal(list.status, 200);
    assert.equal(list.body.data.length, 1);
    assert.equal(list.body.data[0].chartSnapshot, undefined);
    const view = await app.get(`/api/v1/admin/bookings/${booking.id}`).set(admin.auth);
    assert.equal(view.status, 200);
    assert.equal(view.body.data.paymentId, null);
    assert.equal(list.body.data[0].paymentId, null);
    const payment = await prisma.payment.create({
      data: { purpose: 'BOOKING', bookingId: booking.id, customerId: c.user.id, amountPaise: 1000, razorpayOrderId: `order_pid_${booking.id}` },
    });
    const withPay = await app.get(`/api/v1/admin/bookings/${booking.id}`).set(admin.auth);
    assert.equal(withPay.body.data.paymentId, payment.id);
    const listPay = await app.get('/api/v1/admin/bookings').set(admin.auth);
    assert.equal(listPay.body.data[0].paymentId, payment.id);

    const noReason = await app.post(`/api/v1/admin/bookings/${booking.id}/cancel`).set(admin.auth).send({});
    assert.equal(noReason.status, 422);
    const cancel = await app.post(`/api/v1/admin/bookings/${booking.id}/cancel`).set(admin.auth).send({ reason: 'Astrologer unwell' });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.data.status, 'CANCELLED_BY_ADMIN');
    assert.equal(cancel.body.data.refundPercent, 100);

    const audits = await prisma.securityAuditLog.findMany({ where: { event: 'ADMIN_BOOKING_ACCESS' } });
    assert.deepEqual(audits.map((a) => a.metadata.action).sort(), ['CANCEL', 'LIST', 'LIST', 'VIEW', 'VIEW']);
    const actions = await prisma.adminAction.findMany();
    assert.equal(actions.length, 1);
    assert.equal(actions[0].action, 'BOOKING_CANCELLED');
    assert.equal(actions[0].reason, 'Astrologer unwell');
    assert.equal(await prisma.outboxEvent.count({ where: { eventType: 'booking.cancelled' } }), 1);
  });

  it('hides the maintenance trigger without a secret and guards it with one', async () => {
    const hidden = await build().post(MAINTENANCE_PATH);
    assert.equal(hidden.status, 404);

    const secret = 'm'.repeat(40);
    const app = build(testConfig({ ADMIN_EMAILS: ADMIN, ASTROLOGER_EMAILS: ASTRO, MAINTENANCE_CRON_SECRET: secret }));
    assert.equal((await app.post(MAINTENANCE_PATH)).status, 401);
    assert.equal((await app.post(MAINTENANCE_PATH).set(MAINTENANCE_HEADER, 'x'.repeat(40))).status, 401);

    const c = await createUser(prisma);
    await prisma.booking.create({
      data: bookingData(c.id, new Date(slotAt(3)), { status: 'PENDING_PAYMENT', holdExpiresAt: new Date(Date.now() - MINUTE) }),
    });
    const run1 = await app.post(MAINTENANCE_PATH).set(MAINTENANCE_HEADER, secret);
    assert.equal(run1.status, 202);
    const { consultations: _c1, intelligence: _i1, notifications: _n1, ...sweep1 } = run1.body.data;
    assert.deepEqual(sweep1, { expiredHolds: 1, expiredProposals: 0, slotsEnded: 0 });
    const run2 = await app.post(MAINTENANCE_PATH).set(MAINTENANCE_HEADER, secret);
    const { consultations: _c2, intelligence: _i2, notifications: _n2, ...sweep2 } = run2.body.data;
    assert.deepEqual(sweep2, { expiredHolds: 0, expiredProposals: 0, slotsEnded: 0 });
  });
});

describe('booking lifecycle over time', needsDb, () => {
  const prisma = openPrisma();
  let clock;
  const service = createBookingService({ prisma, now: () => clock });
  const SLOT_16 = new Date(BASE.getTime() + 2 * HOUR); // 16:00 IST
  const SLOT_18 = new Date(BASE.getTime() + 4 * HOUR); // 18:00 IST
  let customer, customerP, astroP, adminP;

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => {
    await resetDb(prisma);
    await createConfig(prisma);
    clock = BASE.getTime() - 5 * DAY;
    customer = await createUser(prisma);
    const astro = await createUser(prisma);
    const admin = await createUser(prisma);
    customerP = { userId: customer.id, roles: ['CUSTOMER'] };
    astroP = { userId: astro.id, roles: ['ASTROLOGER'] };
    adminP = { userId: admin.id, roles: ['ADMIN'] };
  });

  const confirmed = (startsAt = BASE, overrides = {}) =>
    prisma.booking.create({ data: bookingData(customer.id, startsAt, overrides) });

  async function reserveAs(userId, startsAt) {
    const chart = await createChart(prisma, userId);
    return service.reserve({ userId, roles: ['CUSTOMER'] }, { startsAt: startsAt.toISOString(), chartId: chart.id, consent: CONSENT });
  }

  it('expires a hold after 10 minutes and gives the slot to someone else', async () => {
    const first = await reserveAs(customer.id, BASE);
    clock += 9 * MINUTE;
    const other = await createUser(prisma);
    const blocked = await caught(() => reserveAs(other.id, BASE));
    assert.equal(blocked.code, 'SLOT_UNAVAILABLE');

    clock += 2 * MINUTE;
    const second = await reserveAs(other.id, BASE);
    assert.equal(second.status, 'PENDING_PAYMENT');
    const old = await prisma.booking.findUnique({ where: { id: first.id } });
    assert.equal(old.status, 'EXPIRED');
    const hist = await prisma.bookingStatusHistory.findFirst({ where: { bookingId: first.id, toStatus: 'EXPIRED' } });
    assert.equal(hist.actorType, 'SYSTEM');
    assert.equal(hist.reason, 'HOLD_EXPIRED');
    // The expired customer may hold again.
    const again = await reserveAs(customer.id, SLOT_16);
    assert.equal(again.status, 'PENDING_PAYMENT');
  });

  for (const [label, before, percent] of [
    ['more than 24 h', 5 * DAY, 100],
    ['between 2 and 24 h', 10 * HOUR, 50],
    ['under 2 h', 1 * HOUR, 0],
  ]) {
    it(`refunds ${percent}% when the customer cancels ${label} before`, async () => {
      const booking = await confirmed();
      clock = BASE.getTime() - before;
      const res = await service.cancelAsCustomer(customerP, booking.id, { reason: 'plans changed' });
      assert.equal(res.status, 'CANCELLED_BY_CUSTOMER');
      assert.equal(res.refundPercent, percent);
      const events = await prisma.outboxEvent.findMany({ where: { aggregateId: booking.id } });
      assert.equal(events.length, 1);
      assert.equal(events[0].eventType, 'booking.cancelled');
      assert.equal(events[0].payload.refundPercent, percent);
      const again = await caught(() => service.cancelAsCustomer(customerP, booking.id, {}));
      assert.equal(again.code, 'INVALID_STATUS_TRANSITION');
    });
  }

  it('lets the customer reschedule once, at least 24 h ahead, to a different free slot', async () => {
    const booking = await confirmed();
    const same = await caught(() => service.reschedule(customerP, booking.id, { startsAt: BASE.toISOString() }));
    assert.equal(same.code, 'SAME_SLOT');

    const moved = await service.reschedule(customerP, booking.id, { startsAt: SLOT_16.toISOString() });
    assert.equal(+moved.startsAt, +SLOT_16);
    assert.equal(moved.rescheduleCount, 1);
    assert.equal(await prisma.outboxEvent.count({ where: { eventType: 'booking.rescheduled' } }), 1);

    const limit = await caught(() => service.reschedule(customerP, booking.id, { startsAt: SLOT_18.toISOString() }));
    assert.equal(limit.code, 'RESCHEDULE_LIMIT_REACHED');
  });

  it('refuses a customer reschedule within 24 h and of a non-confirmed booking', async () => {
    const booking = await confirmed();
    clock = BASE.getTime() - 10 * HOUR;
    const late = await caught(() => service.reschedule(customerP, booking.id, { startsAt: SLOT_16.toISOString() }));
    assert.equal(late.code, 'RESCHEDULE_TOO_LATE');
    assert.equal(late.statusCode, 422);

    const held = await confirmed(SLOT_18, { status: 'PENDING_PAYMENT', holdExpiresAt: new Date(clock + 10 * MINUTE) });
    const notConfirmed = await caught(() => service.reschedule(customerP, held.id, { startsAt: SLOT_16.toISOString() }));
    assert.equal(notConfirmed.code, 'NOT_RESCHEDULABLE');
  });

  it('refuses a reschedule onto an occupied slot', async () => {
    const booking = await confirmed();
    const other = await createUser(prisma);
    await prisma.booking.create({ data: bookingData(other.id, SLOT_16) });
    const err = await caught(() => service.reschedule(customerP, booking.id, { startsAt: SLOT_16.toISOString() }));
    assert.equal(err.code, 'SLOT_UNAVAILABLE');
  });

  it('applies an accepted astrologer proposal without using the customer reschedule', async () => {
    const booking = await confirmed();
    const proposed = await service.propose(astroP, booking.id, { startsAt: SLOT_18.toISOString(), reason: 'travel' });
    assert.equal(+proposed.proposal.startsAt, +SLOT_18);
    assert.equal(+proposed.proposal.expiresAt, clock + DAY);
    assert.equal(await prisma.outboxEvent.count({ where: { eventType: 'booking.reschedule_proposed' } }), 1);

    const pending = await caught(() => service.reschedule(customerP, booking.id, { startsAt: SLOT_16.toISOString() }));
    assert.equal(pending.code, 'PROPOSAL_PENDING');
    const twice = await caught(() => service.propose(astroP, booking.id, { startsAt: SLOT_16.toISOString() }));
    assert.equal(twice.code, 'PROPOSAL_PENDING');

    const accepted = await service.acceptProposal(customerP, booking.id);
    assert.equal(+accepted.startsAt, +SLOT_18);
    assert.equal(accepted.rescheduleCount, 0);
    assert.equal(accepted.proposal, null);
    const none = await caught(() => service.acceptProposal(customerP, booking.id));
    assert.equal(none.code, 'NO_OPEN_PROPOSAL');

    // The customer's own free reschedule is still available.
    const moved = await service.reschedule(customerP, booking.id, { startsAt: SLOT_16.toISOString() });
    assert.equal(moved.rescheduleCount, 1);
  });

  it('cancels with a full refund when the customer declines a proposal', async () => {
    const booking = await confirmed();
    await service.propose(astroP, booking.id, { startsAt: SLOT_18.toISOString() });
    const declined = await service.declineProposal(customerP, booking.id);
    assert.equal(declined.status, 'CANCELLED_BY_ASTROLOGER');
    assert.equal(declined.refundPercent, 100);
    const ev = await prisma.outboxEvent.findFirst({ where: { eventType: 'booking.cancelled' } });
    assert.equal(ev.payload.refundPercent, 100);
    assert.equal(ev.payload.cancelledBy, 'CUSTOMER');
    assert.equal(ev.payload.status, 'CANCELLED_BY_ASTROLOGER');
  });

  it('cancels with a full refund when a proposal expires unanswered, exactly once', async () => {
    const booking = await confirmed();
    await service.propose(astroP, booking.id, { startsAt: SLOT_18.toISOString() });
    clock += DAY - MINUTE;
    assert.deepEqual(await service.runMaintenance(), { expiredHolds: 0, expiredProposals: 0, slotsEnded: 0 });
    clock += 2 * MINUTE;
    assert.deepEqual(await service.runMaintenance(), { expiredHolds: 0, expiredProposals: 1, slotsEnded: 0 });
    assert.deepEqual(await service.runMaintenance(), { expiredHolds: 0, expiredProposals: 0, slotsEnded: 0 });
    const row = await prisma.booking.findUnique({ where: { id: booking.id } });
    assert.equal(row.status, 'CANCELLED_BY_ASTROLOGER');
    assert.equal(row.proposalExpiresAt, null);
    assert.equal(await prisma.outboxEvent.count({ where: { eventType: 'booking.cancelled' } }), 1);
    // The proposed slot was never taken.
    const other = await createUser(prisma);
    assert.equal((await reserveAs(other.id, SLOT_18)).status, 'PENDING_PAYMENT');
  });

  it('refuses a proposal too close to the session', async () => {
    const booking = await confirmed();
    clock = BASE.getTime() - 23 * HOUR;
    const err = await caught(() => service.propose(astroP, booking.id, { startsAt: SLOT_18.toISOString() }));
    assert.equal(err.code, 'RESCHEDULE_TOO_LATE');
  });

  it('lets the astrologer cancel a confirmed booking with a full refund', async () => {
    const booking = await confirmed();
    clock = BASE.getTime() - HOUR;
    const res = await service.cancelAsAstrologer(astroP, booking.id, {});
    assert.equal(res.status, 'CANCELLED_BY_ASTROLOGER');
    assert.equal(res.refundPercent, 100);
  });

  it('lets an admin cancel a pending hold without an outbox event', async () => {
    const held = await reserveAs(customer.id, BASE);
    const res = await service.cancelAsAdmin(adminP, held.id, { reason: 'test cleanup' });
    assert.equal(res.status, 'CANCELLED_BY_ADMIN');
    assert.equal(await prisma.outboxEvent.count(), 0);
  });

  it('settles a race between a reschedule and a new reservation for the same slot', async () => {
    for (let round = 0; round < 5; round += 1) {
      await resetDb(prisma);
      await createConfig(prisma);
      customer = await createUser(prisma);
      customerP = { userId: customer.id, roles: ['CUSTOMER'] };
      const booking = await confirmed();
      const other = await createUser(prisma);
      const chart = await createChart(prisma, other.id);
      const results = await Promise.allSettled([
        service.reschedule(customerP, booking.id, { startsAt: SLOT_16.toISOString() }),
        service.reserve({ userId: other.id, roles: ['CUSTOMER'] }, { startsAt: SLOT_16.toISOString(), chartId: chart.id, consent: CONSENT }),
      ]);
      const ok = results.filter((r) => r.status === 'fulfilled');
      assert.equal(ok.length, 1, `round ${round}`);
      assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'SLOT_UNAVAILABLE');
      const atSlot = await prisma.booking.count({ where: { startsAt: SLOT_16 } });
      assert.equal(atSlot, 1);
    }
  });
});
