// Availability: time-zone conversion, schedule configuration, slot listing and blocks (Phase 5).
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { localDate, zonedToUtc } from '../../../src/modules/availability/index.js';
import { addDays } from '../../../src/modules/availability/time.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb, createConfig, createUser, bookingData } from '../../database/fixtures.js';
import { signIn, bearer } from '../sign-in.js';

const TZ = 'Asia/Kolkata';
const ADMIN = 'admin@example.test';
const ASTRO = 'astro@example.test';

describe('availability time zones', () => {
  it('converts IST wall-clock times to UTC and back', () => {
    assert.equal(zonedToUtc('2030-01-15', '14:00', TZ).toISOString(), '2030-01-15T08:30:00.000Z');
    assert.equal(zonedToUtc('2030-01-15', '00:00', TZ).toISOString(), '2030-01-14T18:30:00.000Z');
    assert.equal(localDate(new Date('2030-01-14T18:30:00Z'), TZ), '2030-01-15');
    assert.equal(localDate(new Date('2030-01-14T18:29:59Z'), TZ), '2030-01-14');
  });

  it('handles a zone with daylight saving', () => {
    // New York is UTC-5 in January and UTC-4 in July.
    assert.equal(zonedToUtc('2030-01-15', '14:00', 'America/New_York').toISOString(), '2030-01-15T19:00:00.000Z');
    assert.equal(zonedToUtc('2030-07-15', '14:00', 'America/New_York').toISOString(), '2030-07-15T18:00:00.000Z');
  });

  it('adds days across month and year ends', () => {
    assert.equal(addDays('2030-12-30', 3), '2031-01-02');
    assert.equal(addDays('2030-03-01', -1), '2030-02-28');
  });
});

describe('availability API', needsDb, () => {
  const prisma = openPrisma();
  const config = testConfig({ ADMIN_EMAILS: ADMIN, ASTROLOGER_EMAILS: ASTRO });
  const today = () => localDate(new Date(), TZ);

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => resetDb(prisma));

  function build() {
    return request(
      createApp({ config, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now }),
    );
  }

  it('reports CONFIG_MISSING before any schedule exists', async () => {
    const res = await build().get('/api/v1/availability/slots');
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'CONFIG_MISSING');
  });

  it('lets only an admin change the configuration, with a reason, as a new version', async () => {
    const app = build();
    const admin = await signIn(prisma, config, { email: ADMIN });
    const customer = await signIn(prisma, config, {});

    assert.equal((await app.post('/api/v1/admin/config').send({ reason: 'x' })).status, 401);
    const forbidden = await app.post('/api/v1/admin/config').set(bearer(customer.token)).send({ reason: 'x' });
    assert.equal(forbidden.status, 403);
    const noReason = await app.post('/api/v1/admin/config').set(bearer(admin.token)).send({ sessionPricePaise: 99900 });
    assert.equal(noReason.status, 422);
    const badSlots = await app
      .post('/api/v1/admin/config')
      .set(bearer(admin.token))
      .send({ reason: 'overlap', slotTimes: [{ start: '14:00', end: '15:30' }, { start: '15:00', end: '16:00' }] });
    assert.equal(badSlots.status, 422);

    const noPrice = await app.post('/api/v1/admin/config').set(bearer(admin.token)).send({ reason: 'launch' });
    assert.equal(noPrice.status, 422, 'there is no default price: the first version must set one');

    const first = await app
      .post('/api/v1/admin/config')
      .set(bearer(admin.token))
      .send({ reason: 'launch', sessionPricePaise: 150000 });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.version, 1);
    assert.equal(first.body.data.timezone, TZ);

    const second = await app
      .post('/api/v1/admin/config')
      .set(bearer(admin.token))
      .send({ reason: 'new price', sessionPricePaise: 99900 });
    assert.equal(second.status, 201);
    assert.equal(second.body.data.version, 2);
    assert.equal(second.body.data.sessionPricePaise, 99900);
    assert.equal(second.body.data.windowEndDays, 30, 'unchanged fields carry over');

    const current = await app.get('/api/v1/availability/config');
    assert.equal(current.body.data.version, 2);
    assert.equal(await prisma.adminAction.count({ where: { action: 'CONFIG_CHANGED' } }), 2);
    assert.equal(await prisma.securityAuditLog.count({ where: { event: 'CONFIG_CHANGED', userId: admin.user.id } }), 2);
  });

  it('lists slots only inside the booking window, in UTC', async () => {
    await createConfig(prisma);
    const res = await build().get('/api/v1/availability/slots').query({ from: addDays(today(), -5), to: addDays(today(), 60) });
    assert.equal(res.status, 200);
    assert.equal(res.body.meta.timezone, TZ);
    assert.equal(res.body.meta.from, addDays(today(), 2));
    assert.equal(res.body.meta.to, addDays(today(), 30));
    assert.equal(res.body.data.length, 29 * 3);
    const first = res.body.data[0];
    assert.equal(first.date, addDays(today(), 2));
    assert.equal(first.start, '14:00');
    assert.equal(first.startsAt, zonedToUtc(first.date, '14:00', TZ).toISOString());
    assert.ok(res.body.data.every((slot) => slot.available));
  });

  it('marks booked and blocked slots unavailable', async () => {
    await createConfig(prisma);
    const day = addDays(today(), 5);
    const customer = await createUser(prisma);
    await prisma.booking.create({ data: bookingData(customer.id, zonedToUtc(day, '14:00', TZ)) });
    const astro = await signIn(prisma, config, { email: ASTRO });
    const block = await build().post('/api/v1/availability/blocks').set(bearer(astro.token)).send({ date: day, start: '18:00' });
    assert.equal(block.status, 201);

    const res = await build().get('/api/v1/availability/slots').query({ from: day, to: day });
    assert.deepEqual(
      res.body.data.map((s) => [s.start, s.available]),
      [['14:00', false], ['16:00', true], ['18:00', false]],
    );
  });

  it('creates, lists and removes blocks, and refuses to block a booked slot', async () => {
    await createConfig(prisma);
    const app = build();
    const day = addDays(today(), 6);
    const astro = await signIn(prisma, config, { email: ASTRO });
    const customer = await signIn(prisma, config, {});

    assert.equal((await app.post('/api/v1/availability/blocks').send({ date: day })).status, 401);
    const forbidden = await app.post('/api/v1/availability/blocks').set(bearer(customer.token)).send({ date: day });
    assert.equal(forbidden.status, 403);
    const past = await app.post('/api/v1/availability/blocks').set(bearer(astro.token)).send({ date: addDays(today(), -1) });
    assert.equal(past.status, 422);
    const oddStart = await app.post('/api/v1/availability/blocks').set(bearer(astro.token)).send({ date: day, start: '15:00' });
    assert.equal(oddStart.status, 422);

    const wholeDay = await app.post('/api/v1/availability/blocks').set(bearer(astro.token)).send({ date: day, note: 'travel' });
    assert.equal(wholeDay.status, 201);
    assert.equal(wholeDay.body.data.date, day);
    assert.equal(wholeDay.body.data.start, null);

    const slots = await app.get('/api/v1/availability/slots').query({ from: day, to: day });
    assert.ok(slots.body.data.every((s) => !s.available));

    const listed = await app.get('/api/v1/availability/blocks').set(bearer(astro.token));
    assert.equal(listed.status, 200);
    assert.deepEqual(listed.body.data.map((b) => b.id), [wholeDay.body.data.id]);

    const removed = await app.delete(`/api/v1/availability/blocks/${wholeDay.body.data.id}`).set(bearer(astro.token));
    assert.equal(removed.status, 204);
    const again = await app.delete(`/api/v1/availability/blocks/${wholeDay.body.data.id}`).set(bearer(astro.token));
    assert.equal(again.status, 404);

    const booked = addDays(today(), 7);
    await prisma.booking.create({ data: bookingData(customer.user.id, zonedToUtc(booked, '16:00', TZ)) });
    const refused = await app.post('/api/v1/availability/blocks').set(bearer(astro.token)).send({ date: booked });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, 'SLOT_HAS_BOOKINGS');
    const otherSlot = await app.post('/api/v1/availability/blocks').set(bearer(astro.token)).send({ date: booked, start: '14:00' });
    assert.equal(otherSlot.status, 201);
  });
});
