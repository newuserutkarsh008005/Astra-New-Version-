// Phase 9: reports, notifications, reviews, analytics (real PostgreSQL, fake storage and mailer).
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { createReportService } from '../../../src/modules/reports/service.js';
import { createNotificationService } from '../../../src/modules/notifications/service.js';
import { createReviewService } from '../../../src/modules/reviews/service.js';
import { createAnalyticsService } from '../../../src/modules/analytics/service.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, createConfig, resetDb, createUser, bookingData, capturedPayment, caught, BASE, DAY } from '../../database/fixtures.js';
import { signIn } from '../sign-in.js';

const CUST = (u) => ({ roles: ['CUSTOMER'], userId: u.id });
const STAFF = (u) => ({ roles: ['ASTROLOGER'], userId: u.id });
const ADMIN = (u) => ({ roles: ['ADMIN'], userId: u.id });

function fakeStorage() {
  const uploads = [];
  return { bucket: 'test', uploads, async upload(o) { uploads.push(o); }, async signedUrl({ key }) { return `https://signed.test/${key}`; } };
}

describe('Phase 9', needsDb, () => {
  let prisma;
  before(() => { prisma = openPrisma(); });
  after(() => prisma?.$disconnect());
  beforeEach(async () => { await resetDb(prisma); await createConfig(prisma); });

  async function booking(status, offset = 0) {
    const user = await createUser(prisma, { email: `c-${Math.random()}@example.test` });
    const b = await prisma.booking.create({ data: bookingData(user.id, new Date(BASE.getTime() + DAY * (1 + offset)), { status }) });
    return { user, b };
  }

  it('reports: draft -> approve -> release -> customer download; customer cannot see drafts', async () => {
    const { user, b } = await booking('CONFIRMED');
    const staff = await createUser(prisma, { email: 'astro@example.test' });
    const c = await prisma.consultation.create({ data: { bookingId: b.id, transcriptStatus: 'COLLECTING' } });
    const storage = fakeStorage();
    const svc = createReportService({ prisma, storage });
    const d = await svc.createDraft(STAFF(staff), c.id);
    assert.equal(d.version, 1);
    assert.deepEqual(await svc.list(CUST(user), c.id), []);
    assert.equal((await caught(() => svc.download(CUST(user), d.id))).statusCode, 404);
    await svc.updateDraft(STAFF(staff), d.id, { summary: 'Career timing', recommendations: 'Wait' });
    assert.equal((await caught(() => svc.release(STAFF(staff), d.id))).statusCode, 409);
    await svc.approve(STAFF(staff), d.id);
    const r = await svc.release(STAFF(staff), d.id);
    assert.equal(r.status, 'RELEASED');
    assert.equal(storage.uploads.length, 1);
    assert.equal(storage.uploads[0].body.subarray(0, 5).toString(), '%PDF-');
    const dl = await svc.download(CUST(user), d.id);
    assert.equal(dl.expiresInSeconds, 300);
    assert.equal(await prisma.documentAccessLog.count(), 1);
    const other = await createUser(prisma, { email: 'other@example.test' });
    assert.equal((await caught(() => svc.download(CUST(other), d.id))).statusCode, 404);
    assert.equal((await caught(() => createReportService({ prisma }).release(STAFF(staff), d.id))).statusCode, 503);
  });

  it('reports: owner attachment is released together with the generated PDF', async () => {
    const { user, b } = await booking('CONFIRMED');
    const owner = await createUser(prisma, { email: 'owner@example.test' });
    const c = await prisma.consultation.create({ data: { bookingId: b.id, transcriptStatus: 'COLLECTING' } });
    const storage = fakeStorage();
    const svc = createReportService({ prisma, storage, ownerEmail: 'owner@example.test' });
    const OWNER = { roles: ['ASTROLOGER'], userId: owner.id, email: 'owner@example.test' };
    const pdf = Buffer.from('%PDF-1.4 test');
    const d = await svc.createDraft(OWNER, c.id);
    assert.equal((await caught(() => svc.uploadAttachment({ ...OWNER, email: 'x@example.test' }, d.id, pdf, 'application/pdf'))).statusCode, 403);
    assert.equal((await caught(() => svc.uploadAttachment(OWNER, d.id, Buffer.from('hello'), 'application/pdf'))).statusCode, 400);
    assert.equal((await caught(() => svc.uploadAttachment(OWNER, d.id, pdf, 'text/plain'))).statusCode, 400);
    assert.equal((await caught(() => svc.uploadAttachment(OWNER, d.id, Buffer.concat([pdf, Buffer.alloc(10 * 1024 * 1024)]), 'application/pdf'))).statusCode, 400);
    assert.equal((await caught(() => createReportService({ prisma, ownerEmail: 'owner@example.test' }).uploadAttachment(OWNER, d.id, pdf, 'application/pdf'))).statusCode, 503);
    await svc.uploadAttachment(OWNER, d.id, Buffer.from('%PDF-1.4 first'), 'application/pdf');
    const up = await svc.uploadAttachment(OWNER, d.id, pdf, 'application/pdf');
    assert.equal(up.hasAttachment, true);
    assert.equal(await prisma.storedObject.count({ where: { uploadStatus: 'DELETED' } }), 1);
    await svc.approve(OWNER, d.id);
    const r = await svc.release(OWNER, d.id);
    assert.equal(r.status, 'RELEASED');
    assert.equal(r.hasPdf && r.hasAttachment, true);
    const dl = await svc.download(CUST(user), d.id);
    assert.ok(dl.url && dl.attachmentUrl);
    assert.equal(await prisma.documentAccessLog.count(), 2);
    const att = await prisma.storedObject.findFirst({ where: { uploadStatus: 'UPLOADED', objectKey: { contains: 'attachment' } } });
    assert.equal(att.ownerId, user.id);
    assert.equal((await caught(() => svc.uploadAttachment(OWNER, d.id, pdf, 'application/pdf'))).statusCode, 409);
  });

  it('reports: release refuses when the attachment is no longer available', async () => {
    const { b } = await booking('CONFIRMED');
    const owner = await createUser(prisma, { email: 'owner@example.test' });
    const c = await prisma.consultation.create({ data: { bookingId: b.id, transcriptStatus: 'COLLECTING' } });
    const svc = createReportService({ prisma, storage: fakeStorage(), ownerEmail: 'owner@example.test' });
    const OWNER = { roles: ['ASTROLOGER'], userId: owner.id, email: 'owner@example.test' };
    const d = await svc.createDraft(OWNER, c.id);
    await svc.uploadAttachment(OWNER, d.id, Buffer.from('%PDF-1.4'), 'application/pdf');
    await svc.approve(OWNER, d.id);
    await prisma.storedObject.updateMany({ data: { uploadStatus: 'DELETED' } });
    assert.equal((await caught(() => svc.release(OWNER, d.id))).statusCode, 409);
    const after = await prisma.report.findUnique({ where: { id: d.id } });
    assert.equal(after.status, 'APPROVED');
    assert.equal(after.pdfObjectId, null);
  });

  it('notifications: outbox fan-out is idempotent; email send, quota deferral', async () => {
    const { user, b } = await booking('CONFIRMED');
    await prisma.outboxEvent.create({ data: { eventType: 'booking.confirmed', aggregateType: 'BOOKING', aggregateId: b.id, payload: {} } });
    const noMail = createNotificationService({ prisma });
    assert.equal((await noMail.runMaintenance()).fannedOut, 1);
    assert.equal((await noMail.runMaintenance()).fannedOut, 0);
    assert.equal(await prisma.notification.count(), 1);
    assert.equal(await prisma.notificationDelivery.count({ where: { channel: 'EMAIL', status: 'PENDING' } }), 1);

    const [n] = await noMail.listMine(CUST(user));
    await noMail.markRead(CUST(user), n.id);
    const stranger = await createUser(prisma, { email: 's@example.test' });
    assert.equal((await caught(() => noMail.markRead(CUST(stranger), n.id))).statusCode, 404);

    const quota = Object.assign(new Error('quota'), { quota: true });
    const failing = createNotificationService({ prisma, mailer: { async send() { throw quota; } } });
    await failing.runMaintenance();
    assert.equal((await prisma.notificationDelivery.findFirst({ where: { channel: 'EMAIL' } })).status, 'DEFERRED_QUOTA');

    const sent = [];
    const later = createNotificationService({ prisma, mailer: { async send(m) { sent.push(m); } }, now: () => Date.now() + DAY });
    await later.runMaintenance();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, user.email);
    assert.equal((await prisma.notificationDelivery.findFirst({ where: { channel: 'EMAIL' } })).status, 'SENT');
  });

  it('reviews: completed only, one per booking, admin hide removes from public list', async () => {
    const { user, b } = await booking('COMPLETED');
    const pending = await booking('CONFIRMED', 1);
    const admin = await createUser(prisma, { email: 'admin@example.test' });
    const svc = createReviewService({ prisma });
    assert.equal((await caught(() => svc.create(CUST(pending.user), pending.b.id, { rating: 5 }))).code, 'BOOKING_NOT_COMPLETED');
    const r = await svc.create(CUST(user), b.id, { rating: 4, comment: 'Helpful' });
    assert.equal((await caught(() => svc.create(CUST(user), b.id, { rating: 5 }))).code, 'REVIEW_EXISTS');
    await svc.report(CUST(pending.user), r.id, { reason: 'spam' });
    assert.equal((await svc.listPublic()).summary.count, 1);
    await svc.setHidden(ADMIN(admin), r.id, true, "abuse");
    assert.equal((await svc.listPublic()).summary.count, 0);
    assert.equal(await prisma.adminAction.count({ where: { targetType: 'REVIEW' } }), 1);
    assert.equal((await caught(() => svc.setHidden(ADMIN(admin), r.id, true, "again"))).code, 'REVIEW_STATE');
  });

  it('analytics overview totals + routes are mounted and role-gated', async () => {
    const { user, b } = await booking('CONFIRMED');
    await capturedPayment(prisma, { customerId: user.id, bookingId: b.id, amountPaise: 50000 });
    const o = await createAnalyticsService({ prisma }).overview({});
    assert.equal(o.revenue.grossPaise, 50000);
    assert.equal(o.revenue.netPaise, 50000);

    const config = testConfig({ ADMIN_EMAILS: 'boss@example.test' });
    const app = request(createApp({ config, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now, razorpay: null, calendar: null }));
    const admin = await signIn(prisma, config, { email: 'boss@example.test' });
    const cust = await signIn(prisma, config);
    assert.equal((await app.get('/api/v1/admin/analytics/overview').set(cust.auth)).statusCode, 403);
    const res = await app.get('/api/v1/admin/analytics/overview').set(admin.auth);
    assert.equal(res.status, 200);
    assert.equal((await app.get('/api/v1/reviews')).statusCode, 200);
    assert.equal((await app.get('/api/v1/me/notifications').set(cust.auth)).statusCode, 200);
  });
});
