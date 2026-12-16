// Phase 6 payments tests against real PostgreSQL with a fake Razorpay adapter (no network).
// Covers checkout, signature checks, webhook idempotency, late capture, refunds, reconciliation
// and the admin refund guard.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { MAINTENANCE_PATH, MAINTENANCE_HEADER } from '../../../src/modules/bookings/index.js';
import { createPaymentService, refundAmount, WEBHOOK_PATH } from '../../../src/modules/payments/index.js';
import { localDate, zonedToUtc } from '../../../src/modules/availability/index.js';
import { addDays } from '../../../src/modules/availability/time.js';
import { hmacSha256 } from '../../../src/core/security/crypto.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb, createConfig, createUser, bookingData, HOUR } from '../../database/fixtures.js';
import { signIn } from '../sign-in.js';
import { createFakeRazorpay } from '../../integrations/razorpay/fake-razorpay.js';
import { RazorpayUnavailableError } from '../../../src/integrations/razorpay/client.js';

const TZ = 'Asia/Kolkata';
const ADMIN = 'admin@example.test';
const CONSENT = { allow: true, textVersion: 'v1' };
const KEY_SECRET = 'test_key_secret';
const HOOK_SECRET = 'test_webhook_secret';
const slotAt = (days, time = '14:00') => zonedToUtc(addDays(localDate(new Date(), TZ), days), time, TZ).toISOString();

describe('refundAmount', () => {
  it('floors the percentage share and deducts the fee, never below zero', () => {
    assert.equal(refundAmount({ paidPaise: 150000, percent: 100, feePaise: 3540 }), 146460);
    assert.equal(refundAmount({ paidPaise: 150001, percent: 50, feePaise: 0 }), 75000);
    assert.equal(refundAmount({ paidPaise: 1000, percent: 50, feePaise: 3540 }), 0);
    assert.throws(() => refundAmount({ paidPaise: 1000, percent: 50, feePaise: null }));
  });
});

describe('payments API', needsDb, () => {
  const prisma = openPrisma();
  const config = testConfig({
    ADMIN_EMAILS: ADMIN,
    RAZORPAY_KEY_ID: 'rzp_test_fake',
    RAZORPAY_KEY_SECRET: KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: HOOK_SECRET,
  });
  let fake;

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => {
    await resetDb(prisma);
    await createConfig(prisma);
    fake = createFakeRazorpay();
  });

  const build = (cfg = config, razorpay = fake) =>
    request(createApp({ config: cfg, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now, razorpay }));
  const service = (now = Date.now) => createPaymentService({ prisma, razorpay: fake, config, now });

  async function reserve(app, days = 3, time = '14:00') {
    const c = await signIn(prisma, config);
    const chart = await prisma.birthChart.create({
      data: { customerId: c.user.id, label: 'Me', fullName: 'Test Person', dateOfBirth: new Date('1990-05-17'), placeText: 'Testpur', birthTimeUnknown: true },
    });
    const res = await app.post('/api/v1/bookings').set(c.auth).send({ startsAt: slotAt(days, time), chartId: chart.id, consent: CONSENT });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return { c, booking: res.body.data };
  }

  async function checkout(app) {
    const { c, booking } = await reserve(app);
    const res = await app.post('/api/v1/payments/orders').set(c.auth).send({ bookingId: booking.id });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return { c, booking, order: res.body.data };
  }

  function webhook(app, body, { eventId, secret = HOOK_SECRET } = {}) {
    const raw = JSON.stringify(body);
    const req = app.post(WEBHOOK_PATH).set('Content-Type', 'application/json').set('x-razorpay-signature', hmacSha256(secret, raw));
    if (eventId) req.set('x-razorpay-event-id', eventId);
    return req.send(raw);
  }
  const capturedEvent = (entity) => ({ event: 'payment.captured', payload: { payment: { entity } } });

  it('creates one order per booking, reuses it, and hides the key secret', async () => {
    const app = build();
    const { c, booking, order } = await checkout(app);
    assert.equal(order.keyId, 'rzp_test_fake');
    assert.equal(order.amountPaise, 150000);
    assert.equal(order.currency, 'INR');
    assert.ok(!JSON.stringify(order).includes(KEY_SECRET));
    const again = await app.post('/api/v1/payments/orders').set(c.auth).send({ bookingId: booking.id });
    assert.equal(again.status, 201);
    assert.equal(again.body.data.orderId, order.orderId);
    assert.equal(fake.orders.size, 1);
    assert.equal(await prisma.payment.count(), 1);
  });

  it('rejects orders for someone else\'s booking (404) and non-payable bookings (409)', async () => {
    const app = build();
    const { booking } = await reserve(app);
    const other = await signIn(prisma, config);
    assert.equal((await app.post('/api/v1/payments/orders').set(other.auth).send({ bookingId: booking.id })).status, 404);
    await prisma.booking.update({ where: { id: booking.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    const owner = await prisma.booking.findUnique({ where: { id: booking.id } });
    const { auth } = await (await import('../sign-in.js')).tokenFor(prisma, config, { id: owner.customerId });
    const res = await app.post('/api/v1/payments/orders').set(auth).send({ bookingId: booking.id });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'BOOKING_NOT_PAYABLE');
  });

  it('verifies checkout with a good signature and rejects a tampered one', async () => {
    const app = build();
    const { c, booking, order } = await checkout(app);
    const pay = fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    const bad = await app.post('/api/v1/payments/verify').set(c.auth).send({ orderId: order.orderId, paymentId: pay.id, signature: 'f'.repeat(64) });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'INVALID_SIGNATURE');
    assert.equal((await prisma.booking.findUnique({ where: { id: booking.id } })).status, 'PENDING_PAYMENT');

    const signature = hmacSha256(KEY_SECRET, `${order.orderId}|${pay.id}`);
    const ok = await app.post('/api/v1/payments/verify').set(c.auth).send({ orderId: order.orderId, paymentId: pay.id, signature });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.data.outcome, 'CONFIRMED');
    assert.equal(ok.body.data.bookingStatus, 'CONFIRMED');
    const p = await prisma.payment.findUnique({ where: { id: order.paymentId } });
    assert.equal(p.status, 'CAPTURED');
    assert.equal(p.feePaise, 3540);
  });

  it('applies 100 duplicate webhooks once: one capture, one history row, one outbox row', async () => {
    const app = build();
    const { booking, order } = await checkout(app);
    const pay = fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    const results = await Promise.all(Array.from({ length: 100 }, () => webhook(app, capturedEvent(pay), { eventId: 'evt_dup_1' })));
    assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.filter((r) => r.status !== 200).slice(0, 2).map((r) => [r.status, r.body])));
    assert.equal(results.filter((r) => r.body.data.duplicate === false).length, 1);
    assert.equal(await prisma.webhookEvent.count(), 1);
    const hist = await prisma.bookingStatusHistory.findMany({ where: { bookingId: booking.id, toStatus: 'CONFIRMED' } });
    assert.equal(hist.length, 1);
    assert.equal(await prisma.outboxEvent.count({ where: { aggregateId: booking.id, eventType: 'booking.confirmed' } }), 1);

    // Distinct event ids for the same capture (payment.captured + order.paid) also converge.
    const r2 = await webhook(app, { event: 'order.paid', payload: { payment: { entity: pay } } }, { eventId: 'evt_dup_2' });
    assert.equal(r2.status, 200);
    assert.equal(await prisma.bookingStatusHistory.count({ where: { bookingId: booking.id, toStatus: 'CONFIRMED' } }), 1);
  });

  it('rejects a tampered or wrongly signed webhook before acting', async () => {
    const app = build();
    const { order } = await checkout(app);
    const pay = fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    const wrong = await webhook(app, capturedEvent(pay), { eventId: 'evt_x', secret: 'not_the_secret' });
    assert.equal(wrong.status, 400);
    const raw = JSON.stringify(capturedEvent(pay));
    const tampered = await app
      .post(WEBHOOK_PATH)
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', hmacSha256(HOOK_SECRET, raw))
      .send(raw.replace('150000', '1'));
    assert.equal(tampered.status, 400);
    assert.equal(await prisma.webhookEvent.count(), 0);
    assert.equal((await prisma.payment.findUnique({ where: { id: order.paymentId } })).status, 'CREATED');
  });

  it('ignores a payment.failed arriving after capture (out-of-order events converge)', async () => {
    const app = build();
    const { booking, order } = await checkout(app);
    const pay = fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    await webhook(app, capturedEvent(pay), { eventId: 'evt_c' });
    const failed = { ...pay, status: 'failed', error_code: 'BAD_REQUEST_ERROR' };
    assert.equal((await webhook(app, { event: 'payment.failed', payload: { payment: { entity: failed } } }, { eventId: 'evt_f' })).status, 200);
    assert.equal((await prisma.payment.findUnique({ where: { id: order.paymentId } })).status, 'CAPTURED');
    assert.equal((await prisma.booking.findUnique({ where: { id: booking.id } })).status, 'CONFIRMED');
    // A refund event for an unknown refund is recorded and ignored.
    const r = await webhook(app, { event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_unknown', status: 'processed' } } } }, { eventId: 'evt_r' });
    assert.equal(r.status, 200);
  });

  it('flags an amount mismatch and does not confirm', async () => {
    const app = build();
    const { booking, order } = await checkout(app);
    const pay = fake.capture(order.orderId, { amount: 100, currency: 'INR' });
    await webhook(app, capturedEvent(pay), { eventId: 'evt_m' });
    const p = await prisma.payment.findUnique({ where: { id: order.paymentId } });
    assert.equal(p.status, 'CREATED');
    assert.equal(p.amountMismatch, true);
    assert.equal(await prisma.paymentAttempt.count({ where: { paymentId: p.id } }), 1);
    assert.equal((await prisma.booking.findUnique({ where: { id: booking.id } })).status, 'PENDING_PAYMENT');
  });

  it('re-confirms a lapsed hold when the slot is still free', async () => {
    const app = build();
    const { booking, order } = await checkout(app);
    await prisma.booking.update({ where: { id: booking.id }, data: { status: 'EXPIRED', expiredAt: new Date(), holdExpiresAt: new Date(Date.now() - 1000) } });
    const pay = fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    await webhook(app, capturedEvent(pay), { eventId: 'evt_late_ok' });
    assert.equal((await prisma.booking.findUnique({ where: { id: booking.id } })).status, 'CONFIRMED');
    assert.equal(await prisma.refund.count(), 0);
  });

  it('refunds a late capture in full minus the fee when the slot was taken, and never twice', async () => {
    const app = build();
    const { booking, order } = await checkout(app);
    await prisma.booking.update({ where: { id: booking.id }, data: { status: 'EXPIRED', expiredAt: new Date(), holdExpiresAt: new Date(Date.now() - 1000) } });
    const rival = await createUser(prisma);
    await prisma.booking.create({ data: bookingData(rival.id, new Date(booking.startsAt)) });
    const pay = fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    await webhook(app, capturedEvent(pay), { eventId: 'evt_late_1' });
    await webhook(app, { event: 'order.paid', payload: { payment: { entity: pay } } }, { eventId: 'evt_late_2' });
    assert.equal((await prisma.booking.findUnique({ where: { id: booking.id } })).status, 'EXPIRED');
    const refunds = await prisma.refund.findMany();
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0].reason, 'LATE_CAPTURE');
    assert.equal(refunds[0].amountPaise, 150000 - 3540);
    assert.equal(refunds[0].idempotencyKey, `refund:${booking.id}:LATE_CAPTURE`);
  });

  it('recovers a refund whose provider call timed out without sending it twice', async () => {
    const app = build();
    const { booking, order } = await checkout(app);
    await prisma.booking.update({ where: { id: booking.id }, data: { status: 'EXPIRED', expiredAt: new Date(), holdExpiresAt: new Date(Date.now() - 1000) } });
    const rival = await createUser(prisma);
    await prisma.booking.create({ data: bookingData(rival.id, new Date(booking.startsAt)) });
    const pay = fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    await webhook(app, capturedEvent(pay), { eventId: 'evt_t' });

    const svc = service();
    fake.timeoutAfterNext('createRefund');
    assert.deepEqual(await svc.processRefunds(), { sent: 0, failed: 0, unknown: 1 });
    assert.equal((await prisma.refund.findFirst()).status, 'PROCESSING');
    assert.deepEqual(await svc.processRefunds(), { sent: 0, failed: 0, unknown: 0 }); // not re-sent blindly
    const rec = await svc.reconcile();
    assert.equal(rec.refundsRecovered, 1);
    const refund = await prisma.refund.findFirst();
    assert.ok(refund.razorpayRefundId);
    assert.equal(fake.refunds.get(pay.id).length, 1);

    // The provider later reports it processed (webhook), idempotently.
    const evt = { event: 'refund.processed', payload: { refund: { entity: { id: refund.razorpayRefundId, payment_id: pay.id, status: 'processed' } } } };
    await webhook(app, evt, { eventId: 'evt_rp' });
    await webhook(app, evt, { eventId: 'evt_rp' });
    assert.equal((await prisma.refund.findFirst()).status, 'PROCESSED');
  });

  it('re-queues a PROCESSING refund the provider never saw', async () => {
    const app = build();
    const { c, order } = await checkout(app);
    const pay = fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    await app.post('/api/v1/payments/verify').set(c.auth).send({ orderId: order.orderId, paymentId: pay.id, signature: hmacSha256(KEY_SECRET, `${order.orderId}|${pay.id}`) });
    const refund = await prisma.refund.create({
      data: { paymentId: order.paymentId, amountPaise: 1000, reason: 'ADMIN_OVERRIDE', idempotencyKey: 'k1', status: 'PROCESSING' },
    });
    const rec = await service().reconcile();
    assert.equal(rec.refundsRequeued, 1);
    assert.equal((await prisma.refund.findUnique({ where: { id: refund.id } })).status, 'PENDING');
  });

  it('reconciles a payment stuck in CREATED that the provider captured', async () => {
    const app = build();
    const { booking, order } = await checkout(app);
    fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    assert.equal((await service().reconcile()).paymentsChecked, 0); // too recent
    const later = () => Date.now() + 16 * 60 * 1000;
    const rec = await service(later).reconcile();
    assert.equal(rec.paymentsCaptured, 1);
    assert.equal((await prisma.payment.findUnique({ where: { id: order.paymentId } })).status, 'CAPTURED');
    // The hold lapsed in the shifted clock but the slot is free: re-confirmed.
    assert.equal((await prisma.booking.findUnique({ where: { id: booking.id } })).status, 'CONFIRMED');
  });

  it('turns a customer cancellation into a tiered refund through the outbox, once', async () => {
    const app = build();
    const { c, booking, order } = await checkout(app);
    const pay = fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    await webhook(app, capturedEvent(pay), { eventId: 'evt_cc' });
    const cancel = await app.post(`/api/v1/bookings/${booking.id}/cancel`).set(c.auth).send({});
    assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
    const svc = service();
    const first = await svc.processCancellations();
    assert.equal(first.refundsCreated, 1);
    assert.equal((await svc.processCancellations()).refundsCreated, 0);
    const refund = await prisma.refund.findFirst();
    assert.equal(refund.reason, 'CUSTOMER_TIER');
    assert.equal(refund.percent, 100); // 3 days out
    assert.equal(refund.amountPaise, 150000 - 3540);
    assert.equal((await svc.processRefunds()).sent, 1);
    assert.equal((await svc.processRefunds()).sent, 0);
    assert.equal(fake.refunds.get(pay.id).length, 1);
  });

  it('guards admin refunds: role, capture state, and the captured-amount ceiling', async () => {
    const app = build();
    const { c, order } = await checkout(app);
    const admin = await signIn(prisma, config, { email: ADMIN, role: 'ADMIN' });
    const path = `/api/v1/admin/payments/${order.paymentId}/refunds`;
    assert.equal((await app.post(path).send({ amountPaise: 100, reason: 'test' })).status, 401);
    assert.equal((await app.post(path).set(c.auth).send({ amountPaise: 100, reason: 'test' })).status, 403);
    const notCaptured = await app.post(path).set(admin.auth).send({ amountPaise: 100, reason: 'goodwill' });
    assert.equal(notCaptured.status, 409);
    assert.equal(notCaptured.body.error.code, 'PAYMENT_NOT_CAPTURED');

    const pay = fake.capture(order.orderId, { amount: 150000, currency: 'INR' });
    await webhook(app, capturedEvent(pay), { eventId: 'evt_a' });
    const results = await Promise.all([
      app.post(path).set(admin.auth).send({ amountPaise: 100000, reason: 'goodwill one' }),
      app.post(path).set(admin.auth).send({ amountPaise: 100000, reason: 'goodwill two' }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    const tooMuch = await app.post(path).set(admin.auth).send({ amountPaise: 50001, reason: 'over' });
    assert.equal(tooMuch.status, 409);
    assert.equal(tooMuch.body.error.code, 'REFUND_EXCEEDS_CAPTURED');
    assert.equal((await app.post(path).set(admin.auth).send({ amountPaise: 50000, reason: 'rest' })).status, 201);
    const list = await app.get(path).set(admin.auth);
    assert.equal(list.status, 200);
    assert.equal(list.body.data.length, 2);
    assert.equal(await prisma.adminAction.count({ where: { action: 'REFUND_OVERRIDE' } }), 2);
    assert.equal((await app.get(`/api/v1/admin/payments/${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}/refunds`).set(admin.auth)).status, 404);
  });

  it('returns 401 without auth and 503 when Razorpay is not configured', async () => {
    const app = build();
    assert.equal((await app.post('/api/v1/payments/orders').send({})).status, 401);
    const off = build(testConfig({ ADMIN_EMAILS: ADMIN }), null);
    const c = await signIn(prisma, config);
    const res = await off.post('/api/v1/payments/orders').set(c.auth).send({ bookingId: '00000000-0000-4000-8000-000000000000' });
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'PAYMENTS_NOT_CONFIGURED');
  });

  it('runs payments maintenance after booking expiry from the maintenance trigger', async () => {
    const secret = 's'.repeat(40);
    const app = build(testConfig({ ADMIN_EMAILS: ADMIN, RAZORPAY_KEY_ID: 'rzp_test_fake', RAZORPAY_KEY_SECRET: KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: HOOK_SECRET, MAINTENANCE_CRON_SECRET: secret }));
    const res = await app.post(MAINTENANCE_PATH).set(MAINTENANCE_HEADER, secret);
    assert.equal(res.status, 202, JSON.stringify(res.body));
    assert.ok(res.body.data.payments);
    assert.ok("refunds" in res.body.data.payments);
  });

  it('ignores HOUR import lint', () => assert.equal(HOUR, 3600000));
});

void RazorpayUnavailableError;
