// Phase 7: consultations, Meet sync, consent, session window and transcript intake (real PostgreSQL).
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { createConsultationService } from '../../../src/modules/consultations/index.js';
import { OUTBOX_EVENTS } from '../../../src/modules/bookings/index.js';
import { encrypt } from '../../../src/core/security/crypto.js';
import { GoogleRejectedError, GoogleUnavailableError } from '../../../src/integrations/google/oauth.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb, createConfig, createUser, bookingData, BASE, HOUR } from '../../database/fixtures.js';
import { signIn } from '../sign-in.js';
import { createFakeCalendar } from '../../integrations/google/fake-calendar.js';

const ASTRO = 'astro@example.test';
const ADMIN = 'admin@example.test';
const MIN = 60 * 1000;

describe('consultations', needsDb, () => {
  const prisma = openPrisma();
  const config = testConfig({ ADMIN_EMAILS: ADMIN, ASTROLOGER_EMAILS: ASTRO });
  let clock;
  let calendar;
  let svc;
  let astro;
  let customer;
  const astroP = () => ({ userId: astro.id, roles: ['ASTROLOGER'] });
  const custP = (u = customer) => ({ userId: u.id, roles: ['CUSTOMER'] });

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => {
    await resetDb(prisma);
    await createConfig(prisma);
    clock = BASE.getTime() - 2 * HOUR;
    calendar = createFakeCalendar();
    svc = createConsultationService({ prisma, config, calendar, now: () => clock, logger: silentLogger() });
    astro = await createUser(prisma, { email: ASTRO });
    customer = await createUser(prisma);
  });

  async function confirmed(startsAt = BASE, data = {}) {
    const booking = await prisma.booking.create({ data: bookingData(customer.id, startsAt, data) });
    await prisma.outboxEvent.create({
      data: { eventType: OUTBOX_EVENTS.CONFIRMED, aggregateType: 'Booking', aggregateId: booking.id, payload: {} },
    });
    await svc.processConfirmed();
    const consultation = await prisma.consultation.findUnique({ where: { bookingId: booking.id } });
    return { booking, consultation };
  }

  async function connectOwner(refreshToken = 'owner-refresh-token') {
    await prisma.googleCredential.create({
      data: {
        userId: astro.id,
        refreshTokenEncrypted: encrypt(config.auth.tokenEncryptionKey, refreshToken, `google_credential:${astro.id}`),
        scopes: ['https://www.googleapis.com/auth/calendar.events'],
      },
    });
  }

  it('creates exactly one consultation per confirmed booking, idempotently', async () => {
    const { booking } = await confirmed();
    await prisma.outboxEvent.create({
      data: { eventType: OUTBOX_EVENTS.CONFIRMED, aggregateType: 'Booking', aggregateId: booking.id, payload: {} },
    });
    assert.equal(await svc.processConfirmed(), 0);
    assert.equal(await svc.processConfirmed(), 0);
    assert.equal(await prisma.consultation.count(), 1);
    assert.equal(await prisma.outboxEvent.count({ where: { status: 'PENDING' } }), 0);
  });

  it('reports NOT_CONFIGURED without an adapter and NOT_CONNECTED without the owner credential', async () => {
    await confirmed();
    const bare = createConsultationService({ prisma, config, calendar: null, now: () => clock });
    assert.equal((await bare.syncMeetings()).meetStatus, 'NOT_CONFIGURED');
    assert.equal((await svc.syncMeetings()).meetStatus, 'NOT_CONNECTED');
    assert.equal(calendar.calls.length, 0);
  });

  it('creates the Meet event, caches the access token encrypted, and does not duplicate', async () => {
    const { consultation } = await confirmed();
    await connectOwner();
    const r1 = await svc.runMaintenance();
    assert.equal(r1.meetStatus, 'OK');
    assert.equal(r1.meetCreated, 1);
    assert.equal(calendar.lastRefreshToken, 'owner-refresh-token');
    const cred = await prisma.googleCredential.findUnique({ where: { userId: astro.id } });
    assert.ok(cred.accessTokenEncrypted);
    assert.ok(!cred.accessTokenEncrypted.includes('access-1'));
    assert.ok(!cred.refreshTokenEncrypted.includes('owner-refresh-token'));
    const r2 = await svc.runMaintenance();
    assert.equal(r2.meetCreated, 0);
    assert.equal(calendar.refreshes, 1, 'the cached access token is reused');
    assert.equal(calendar.events.size, 1);
    const row = await prisma.consultation.findUnique({ where: { id: consultation.id } });
    assert.match(row.meetJoinUrl, /^https:\/\/meet\.example\.test\//);
  });

  it('reuses the existing event after a lost insert response (409 path)', async () => {
    await confirmed();
    await connectOwner();
    calendar.lostInsert = true;
    assert.equal((await svc.syncMeetings()).meetStatus, 'UNAVAILABLE');
    const r = await svc.syncMeetings();
    assert.equal(r.meetCreated, 1);
    assert.ok(calendar.calls.includes('get'));
    assert.equal(calendar.events.size, 1);
  });

  it('maps a rejected provider call to REJECTED', async () => {
    await confirmed();
    await connectOwner();
    calendar.failNext = new GoogleRejectedError('refresh_rejected');
    assert.equal((await svc.syncMeetings()).meetStatus, 'REJECTED');
    calendar.failNext = new GoogleUnavailableError('timeout');
    assert.equal((await svc.syncMeetings()).meetStatus, 'UNAVAILABLE');
  });

  it('patches the event on reschedule and deletes it on cancellation', async () => {
    const { booking, consultation } = await confirmed();
    await connectOwner();
    await svc.syncMeetings();
    const newStart = new Date(BASE.getTime() + 24 * HOUR);
    await prisma.booking.update({ where: { id: booking.id }, data: { startsAt: newStart, endsAt: new Date(newStart.getTime() + HOUR) } });
    await prisma.outboxEvent.create({
      data: { eventType: OUTBOX_EVENTS.RESCHEDULED, aggregateType: 'Booking', aggregateId: booking.id, payload: {} },
    });
    assert.equal((await svc.syncMeetings()).meetPatched, 1);
    const [event] = calendar.events.values();
    assert.equal(new Date(event.startsAt).getTime(), newStart.getTime());
    assert.equal((await svc.syncMeetings()).meetPatched, 0);

    await prisma.booking.update({ where: { id: booking.id }, data: { status: 'CANCELLED_BY_CUSTOMER' } });
    assert.equal((await svc.syncMeetings()).meetDeleted, 1);
    assert.equal(calendar.events.size, 0);
    const row = await prisma.consultation.findUnique({ where: { id: consultation.id } });
    assert.equal(row.calendarEventId, null);
    assert.equal(row.meetJoinUrl, null);
  });

  it('enforces access: other customer 404, admin audited without the join link', async () => {
    const { consultation } = await confirmed();
    await prisma.consultation.update({ where: { id: consultation.id }, data: { meetJoinUrl: 'https://meet.example.test/x' } });
    const other = await createUser(prisma);
    await assert.rejects(svc.get(custP(other), consultation.id), (e) => e.statusCode === 404);
    assert.equal((await svc.get(custP(), consultation.id)).meetJoinUrl, 'https://meet.example.test/x');
    const admin = await createUser(prisma, { email: ADMIN });
    const adminView = await svc.get({ userId: admin.id, roles: ['ADMIN'] }, consultation.id);
    assert.equal(adminView.meetJoinUrl, null);
    assert.equal(await prisma.securityAuditLog.count({ where: { event: 'ADMIN_CONSULTATION_ACCESS' } }), 1);
    assert.equal((await svc.list(custP(other))).length, 0);
  });

  it('lets only the astrologer start within the window, then end', async () => {
    const { consultation } = await confirmed();
    await assert.rejects(svc.start(custP(), consultation.id), (e) => e.statusCode === 403);
    clock = BASE.getTime() - 11 * MIN;
    await assert.rejects(svc.start(astroP(), consultation.id), (e) => e.code === 'OUTSIDE_SESSION_WINDOW');
    await assert.rejects(svc.end(astroP(), consultation.id), (e) => e.code === 'CONSULTATION_STATE');
    clock = BASE.getTime() - 9 * MIN;
    assert.equal((await svc.start(astroP(), consultation.id)).status, 'IN_PROGRESS');
    assert.equal((await svc.end(astroP(), consultation.id)).status, 'ENDED');
    await assert.rejects(svc.start(astroP(), consultation.id), (e) => e.code === 'CONSULTATION_STATE');
  });

  it('locks consent withdrawal at the session start', async () => {
    const { consultation } = await confirmed();
    const give = { scope: 'TRANSCRIPTION', allow: true, textVersion: 'v1' };
    assert.equal((await svc.setConsent(custP(), consultation.id, give)).effective, true);
    assert.equal((await svc.setConsent(custP(), consultation.id, { ...give, allow: false })).effective, false);
    await svc.setConsent(custP(), consultation.id, give);
    clock = BASE.getTime();
    await assert.rejects(svc.setConsent(custP(), consultation.id, { ...give, allow: false }), (e) => e.code === 'CONSENT_LOCKED');
    await assert.rejects(svc.setConsent(astroP(), consultation.id, give), (e) => e.statusCode === 403);
  });

  it('accepts transcript segments only with consent, in the window, without duplicates', async () => {
    const { consultation } = await confirmed();
    const batch = { segments: [{ sequence: 0, startMs: 0, endMs: 1000, text: 'hello' }, { sequence: 1, startMs: 1000, endMs: 2000, text: 'there' }] };
    clock = BASE.getTime() + 5 * MIN;
    await assert.rejects(svc.addSegments(custP(), consultation.id, batch), (e) => e.code === 'CONSENT_REQUIRED');
    clock = BASE.getTime() - HOUR;
    await svc.setConsent(custP(), consultation.id, { scope: 'TRANSCRIPTION', allow: true, textVersion: 'v1' });
    await assert.rejects(svc.addSegments(custP(), consultation.id, batch), (e) => e.code === 'OUTSIDE_SESSION_WINDOW');
    clock = BASE.getTime() + 5 * MIN;
    assert.deepEqual(await svc.addSegments(custP(), consultation.id, batch), { received: 2, accepted: 2 });
    assert.deepEqual(await svc.addSegments(custP(), consultation.id, batch), { received: 2, accepted: 0 });
    assert.deepEqual(await svc.addSegments(astroP(), consultation.id, batch), { received: 2, accepted: 2 });
    const roles = await prisma.transcriptSegment.groupBy({ by: ['speakerRole'], _count: true });
    assert.equal(roles.length, 2);
    const row = await prisma.consultation.findUnique({ where: { id: consultation.id } });
    assert.equal(row.transcriptStatus, 'COLLECTING');
    clock = BASE.getTime() + HOUR + 16 * MIN;
    await assert.rejects(svc.addSegments(custP(), consultation.id, batch), (e) => e.code === 'OUTSIDE_SESSION_WINDOW');
  });

  it('serves the HTTP routes with auth and ownership', async () => {
    const app = request(
      createApp({ config, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now, razorpay: null, calendar: null }),
    );
    const c = await signIn(prisma, config);
    const start = new Date(Date.now() + 3 * 24 * HOUR);
    const booking = await prisma.booking.create({ data: bookingData(c.user.id, start) });
    const consultation = await prisma.consultation.create({ data: { bookingId: booking.id } });
    assert.equal((await app.get(`/api/v1/consultations/${consultation.id}`)).status, 401);
    const mine = await app.get(`/api/v1/consultations/${consultation.id}`).set(c.auth);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.data.id, consultation.id);
    const other = await signIn(prisma, config);
    assert.equal((await app.get(`/api/v1/consultations/${consultation.id}`).set(other.auth)).status, 404);
    assert.equal((await app.post(`/api/v1/consultations/${consultation.id}/start`).set(c.auth)).status, 403);
    const consent = await app
      .put(`/api/v1/consultations/${consultation.id}/consent`)
      .set(c.auth)
      .send({ scope: 'TRANSCRIPTION', allow: true, textVersion: 'v1' });
    assert.equal(consent.status, 200);
    const bad = await app.post(`/api/v1/consultations/${consultation.id}/segments`).set(c.auth).send({ segments: [] });
    assert.equal(bad.status, 422);
  });
});
