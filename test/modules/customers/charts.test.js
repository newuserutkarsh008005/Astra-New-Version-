// Phase 4: customer birth charts against real PostgreSQL. Ownership, validation, the upcoming-booking
// delete guard and log redaction of birth details. Synthetic data only.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { needsDb, testConfig, silentLogger, captureLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb, createConfig, bookingData, BASE, DAY } from '../../database/fixtures.js';
import { signIn } from '../sign-in.js';

const CHARTS = '/api/v1/customers/me/charts';
const chart = (over = {}) => ({
  label: 'Me',
  fullName: 'Test Person',
  dateOfBirth: '1990-05-17',
  timeOfBirth: '06:45',
  placeText: 'Testpur',
  latitude: 12.5,
  longitude: 77.25,
  placeTimezone: 'Asia/Kolkata',
  ...over,
});

describe('customer birth charts (real PostgreSQL)', needsDb, () => {
  const prisma = openPrisma();
  const ADMIN = 'admin@example.test';
  const config = testConfig({ ADMIN_EMAILS: ADMIN });

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => resetDb(prisma));

  function build({ logger = silentLogger() } = {}) {
    const app = createApp({ config, logger, db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now });
    return request(app);
  }

  it('rejects unauthenticated requests with 401 and non-customers with 403', async () => {
    const api = build();
    assert.equal((await api.get(CHARTS)).status, 401);
    const admin = await signIn(prisma, config, { email: ADMIN });
    const res = await api.get(CHARTS).set(admin.auth);
    assert.equal(res.status, 403);
  });

  it('creates, lists, reads, updates and deletes the customer’s own chart', async () => {
    const api = build();
    const me = await signIn(prisma, config);

    const created = await api.post(CHARTS).set(me.auth).send(chart());
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const c = created.body.data;
    assert.equal(c.dateOfBirth, '1990-05-17');
    assert.equal(c.timeOfBirth, '06:45');
    assert.equal(c.birthTimeUnknown, false);
    assert.equal(c.latitude, 12.5);
    assert.equal(c.customerId, undefined, 'owner id is not part of the view');

    const list = await api.get(CHARTS).set(me.auth);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.data.map((x) => x.id), [c.id]);

    assert.equal((await api.get(`${CHARTS}/${c.id}`).set(me.auth)).body.data.fullName, 'Test Person');

    const patched = await api.patch(`${CHARTS}/${c.id}`).set(me.auth).send({ birthTimeUnknown: true });
    assert.equal(patched.status, 200, JSON.stringify(patched.body));
    assert.equal(patched.body.data.birthTimeUnknown, true);
    assert.equal(patched.body.data.timeOfBirth, null, 'marking the time unknown clears it');

    const known = await api.patch(`${CHARTS}/${c.id}`).set(me.auth).send({ timeOfBirth: '23:10' });
    assert.equal(known.body.data.birthTimeUnknown, false);
    assert.equal(known.body.data.timeOfBirth, '23:10');

    assert.equal((await api.delete(`${CHARTS}/${c.id}`).set(me.auth)).status, 204);
    assert.equal((await api.get(`${CHARTS}/${c.id}`).set(me.auth)).status, 404);
  });

  it('hides another customer’s chart behind 404 for read, update and delete', async () => {
    const api = build();
    const owner = await signIn(prisma, config);
    const other = await signIn(prisma, config);
    const { body } = await api.post(CHARTS).set(owner.auth).send(chart());
    const url = `${CHARTS}/${body.data.id}`;

    assert.equal((await api.get(url).set(other.auth)).status, 404);
    assert.equal((await api.patch(url).set(other.auth).send({ label: 'x' })).status, 404);
    assert.equal((await api.delete(url).set(other.auth)).status, 404);
    assert.deepEqual((await api.get(CHARTS).set(other.auth)).body.data, []);
    assert.equal((await api.get(`${url}/computed`).set(other.auth)).status, 404);
    const computed = await api.get(`${url}/computed`).set(owner.auth);
    assert.equal(computed.status, 200);
    assert.equal(computed.body.data.planets.length, 9);
    assert.equal((await api.get(url).set(owner.auth)).body.data.label, 'Me', 'untouched');
  });

  it('validates input with 422 and a malformed id with a 4xx', async () => {
    const api = build();
    const me = await signIn(prisma, config);
    const cases = [
      chart({ dateOfBirth: '1990-02-30' }),
      chart({ dateOfBirth: '1899-12-31' }),
      chart({ dateOfBirth: '2999-01-01' }),
      chart({ timeOfBirth: '25:00' }),
      chart({ timeOfBirth: undefined }),
      chart({ birthTimeUnknown: true }),
      chart({ longitude: null }),
      chart({ placeTimezone: 'Mars/Olympus' }),
      chart({ extra: 1 }),
      chart({ label: '   ' }),
    ];
    for (const body of cases) {
      const res = await api.post(CHARTS).set(me.auth).send(body);
      assert.equal(res.status, 422, `${JSON.stringify(body)} → ${res.status}`);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    }
    assert.equal((await api.post(CHARTS).set(me.auth).send(chart({ timeOfBirth: null, birthTimeUnknown: true }))).status, 201);
    const empty = await api.patch(`${CHARTS}/${randomUUID()}`).set(me.auth).send({});
    assert.equal(empty.status, 422);
    const bad = await api.get(`${CHARTS}/not-a-uuid`).set(me.auth);
    assert.ok(bad.status === 400 || bad.status === 422, String(bad.status));
  });

  it('refuses to delete a chart used by an upcoming booking, but allows it after only past bookings', async () => {
    const api = build();
    const me = await signIn(prisma, config);
    await createConfig(prisma);
    const upcoming = (await api.post(CHARTS).set(me.auth).send(chart())).body.data;
    const pastOnly = (await api.post(CHARTS).set(me.auth).send(chart({ label: 'Old' }))).body.data;

    await prisma.booking.create({ data: bookingData(me.user.id, BASE, { chartId: upcoming.id }) });
    const past = await prisma.booking.create({
      data: bookingData(me.user.id, new Date(Date.now() - 30 * DAY), { chartId: pastOnly.id }),
    });

    const refused = await api.delete(`${CHARTS}/${upcoming.id}`).set(me.auth);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, 'CHART_IN_USE');
    assert.equal((await api.get(`${CHARTS}/${upcoming.id}`).set(me.auth)).status, 200);

    assert.equal((await api.delete(`${CHARTS}/${pastOnly.id}`).set(me.auth)).status, 204);
    const kept = await prisma.booking.findUnique({ where: { id: past.id } });
    assert.equal(kept.chartId, null, 'the past booking keeps its row; the link is cleared');
  });

  it('never writes birth details to the logs', async () => {
    const { logger, lines } = captureLogger('debug');
    const api = build({ logger });
    const me = await signIn(prisma, config);
    const body = chart({ fullName: 'Zyxwv Secretname', placeText: 'Qwertyville', dateOfBirth: '1971-03-09' });
    await api.post(CHARTS).set(me.auth).send(body);
    await api.post(CHARTS).set(me.auth).send({ ...body, dateOfBirth: '1971-02-31' });
    const text = JSON.stringify(lines);
    for (const secret of ['Zyxwv', 'Qwertyville', '1971-03-09', '1971-02-31', me.token]) {
      assert.ok(!text.includes(secret), `log contains ${secret === me.token ? 'the access token' : secret}`);
    }
  });
});
