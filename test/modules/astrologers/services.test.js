// Service catalogue: owner-only CRUD, public listing, booking snapshot, concurrency and DB checks.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { localDate, zonedToUtc } from '../../../src/modules/availability/index.js';
import { addDays } from '../../../src/modules/availability/time.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb, createConfig, caught } from '../../database/fixtures.js';
import { signIn } from '../sign-in.js';

const TZ = 'Asia/Kolkata';
const ASTRO = 'astro@example.test';
const CONSENT = { allow: true, textVersion: 'v1' };
const slotAt = (days, time = '14:00') => zonedToUtc(addDays(localDate(new Date(), TZ), days), time, TZ).toISOString();

describe('services catalogue', needsDb, () => {
  const prisma = openPrisma();
  const config = testConfig({ ASTROLOGER_EMAILS: ASTRO });

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => {
    await resetDb(prisma);
    await createConfig(prisma);
  });

  const build = () =>
    request(createApp({ config, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now }));

  async function customerWithChart() {
    const who = await signIn(prisma, config);
    const chart = await prisma.birthChart.create({
      data: { customerId: who.user.id, label: 'Me', fullName: 'Test Person', dateOfBirth: new Date('1990-05-17'), placeText: 'Testpur', birthTimeUnknown: true },
    });
    return { ...who, chart };
  }

  const NEW = { name: 'Career reading', description: 'Focus on work', durationMinutes: 45, pricePaise: 99900 };

  it('lets only the owner astrologer manage services; the public list shows active ones', async () => {
    const app = build();
    const astro = await signIn(prisma, config, { email: ASTRO });
    const cust = await signIn(prisma, config);

    assert.equal((await app.get('/api/v1/astrologer/services')).status, 401);
    assert.equal((await app.post('/api/v1/astrologer/services').send(NEW)).status, 401);
    assert.equal((await app.get('/api/v1/astrologer/services').set(cust.auth)).status, 403);
    assert.equal((await app.post('/api/v1/astrologer/services').set(cust.auth).send(NEW)).status, 403);

    const created = await app.post('/api/v1/astrologer/services').set(astro.auth).send(NEW);
    assert.equal(created.status, 201);
    const s = created.body.data;
    assert.equal(s.name, NEW.name);
    assert.equal(s.durationMinutes, 45);
    assert.equal(s.pricePaise, 99900);
    assert.equal(s.currency, 'INR');
    assert.equal(s.active, true);

    assert.equal((await app.post('/api/v1/astrologer/services').set(astro.auth).send({ ...NEW, durationMinutes: 10 })).status, 422);
    assert.equal((await app.post('/api/v1/astrologer/services').set(astro.auth).send({ ...NEW, pricePaise: 0 })).status, 422);
    assert.equal((await app.post('/api/v1/astrologer/services').set(astro.auth).send({ ...NEW, extra: 1 })).status, 422);
    assert.equal((await app.patch(`/api/v1/astrologer/services/${s.id}`).set(astro.auth).send({})).status, 422);

    const patched = await app.patch(`/api/v1/astrologer/services/${s.id}`).set(astro.auth).send({ pricePaise: 120000, description: null });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.data.pricePaise, 120000);
    assert.equal(patched.body.data.description, null);
    assert.equal((await app.patch(`/api/v1/astrologer/services/${s.id}`).set(cust.auth).send({ pricePaise: 1 })).status, 403);
    assert.equal((await app.patch('/api/v1/astrologer/services/not-a-uuid').set(astro.auth).send({ pricePaise: 1 })).status, 404);

    const pub = await app.get('/api/v1/services');
    assert.equal(pub.status, 200);
    assert.equal(pub.body.data.length, 1);

    assert.equal((await app.delete(`/api/v1/astrologer/services/${s.id}`).set(cust.auth)).status, 403);
    const del = await app.delete(`/api/v1/astrologer/services/${s.id}`).set(astro.auth);
    assert.equal(del.status, 200);
    assert.equal(del.body.data.active, false);
    assert.equal(await prisma.service.count(), 1, 'deactivated, not deleted');
    assert.equal((await app.get('/api/v1/services')).body.data.length, 0);
    assert.equal((await app.get('/api/v1/astrologer/services').set(astro.auth)).body.data.length, 1);
  });

  it('snapshots the service on the booking and keeps the snapshot after later edits', async () => {
    const app = build();
    const astro = await signIn(prisma, config, { email: ASTRO });
    const svc = (await app.post('/api/v1/astrologer/services').set(astro.auth).send(NEW)).body.data;
    const c = await customerWithChart();
    const res = await app.post('/api/v1/bookings').set(c.auth).send({ startsAt: slotAt(3), chartId: c.chart.id, serviceId: svc.id, consent: CONSENT });
    assert.equal(res.status, 201);
    const b = res.body.data;
    assert.equal(b.serviceId, svc.id);
    assert.equal(b.serviceName, NEW.name);
    assert.equal(b.serviceDurationMinutes, 45);
    assert.equal(b.pricePaise, 99900);

    await app.patch(`/api/v1/astrologer/services/${svc.id}`).set(astro.auth).send({ name: 'Renamed', pricePaise: 500000 });
    const again = await app.get(`/api/v1/bookings/${b.id}`).set(c.auth);
    assert.equal(again.body.data.serviceName, NEW.name);
    assert.equal(again.body.data.pricePaise, 99900);

    // Without a service the configured default price applies and snapshot fields are null.
    const d = await customerWithChart();
    const plain = await app.post('/api/v1/bookings').set(d.auth).send({ startsAt: slotAt(4), chartId: d.chart.id, consent: CONSENT });
    assert.equal(plain.status, 201);
    assert.equal(plain.body.data.serviceId, null);
    assert.equal(plain.body.data.pricePaise, 150000);
  });

  it('rejects inactive, unknown and too-long services', async () => {
    const app = build();
    const astro = await signIn(prisma, config, { email: ASTRO });
    const svc = (await app.post('/api/v1/astrologer/services').set(astro.auth).send(NEW)).body.data;
    const long = (await app.post('/api/v1/astrologer/services').set(astro.auth).send({ ...NEW, name: 'Long', durationMinutes: 90 })).body.data;
    await app.delete(`/api/v1/astrologer/services/${svc.id}`).set(astro.auth);
    const c = await customerWithChart();
    const body = (serviceId) => ({ startsAt: slotAt(3), chartId: c.chart.id, serviceId, consent: CONSENT });

    const inactive = await app.post('/api/v1/bookings').set(c.auth).send(body(svc.id));
    assert.equal(inactive.status, 409);
    assert.equal(inactive.body.error.code, 'SERVICE_INACTIVE');
    assert.equal((await app.post('/api/v1/bookings').set(c.auth).send(body('00000000-0000-4000-8000-000000000000'))).status, 404);
    assert.equal((await app.post('/api/v1/bookings').set(c.auth).send(body(long.id))).status, 400);
    assert.equal(await prisma.booking.count(), 0);
  });

  it('allows exactly one of 50 concurrent service reservations for one slot', async () => {
    const app = build();
    const astro = await signIn(prisma, config, { email: ASTRO });
    const svc = (await app.post('/api/v1/astrologer/services').set(astro.auth).send(NEW)).body.data;
    const customers = await Promise.all(Array.from({ length: 50 }, () => customerWithChart()));
    const startsAt = slotAt(5, '16:00');
    const results = await Promise.all(
      customers.map((c) => app.post('/api/v1/bookings').set(c.auth).send({ startsAt, chartId: c.chart.id, serviceId: svc.id, consent: CONSENT })),
    );
    const statuses = results.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 201).length, 1, `statuses: ${statuses}`);
    for (const r of results.filter((x) => x.status !== 201)) assert.equal(r.body.error.code, 'SLOT_UNAVAILABLE');
    assert.equal(await prisma.booking.count(), 1);
  });

  it('enforces the database CHECK constraints', async () => {
    const base = { name: 'X', durationMinutes: 30, pricePaise: 100 };
    assert.match((await caught(() => prisma.service.create({ data: { ...base, durationMinutes: 5 } }))).message, /check/i);
    assert.match((await caught(() => prisma.service.create({ data: { ...base, pricePaise: 0 } }))).message, /check/i);
    assert.match((await caught(() => prisma.service.create({ data: { ...base, name: '   ' } }))).message, /check/i);
    const ok = await prisma.service.create({ data: base });
    assert.equal(ok.active, true);
  });
});
