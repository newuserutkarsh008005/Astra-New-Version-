// Admin system monitoring and maintenance against real PostgreSQL: role checks, metrics shape, job
// status counts with clipped errors, and an audited maintenance run. Synthetic data only.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { createSystemService } from '../../../src/modules/admin/index.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb } from '../../database/fixtures.js';
import { signIn } from '../sign-in.js';

const BASE = '/api/v1/admin/system';

describe('admin system routes (real PostgreSQL)', needsDb, () => {
  const prisma = openPrisma();
  const ADMIN = 'admin@example.test';
  const config = testConfig({ ADMIN_EMAILS: ADMIN });

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => resetDb(prisma));

  const build = () =>
    request(createApp({ config, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now }));

  it('rejects unauthenticated callers with 401 and non-admins with 403', async () => {
    const api = build();
    const customer = await signIn(prisma, config);
    for (const [m, p] of [['get', 'metrics'], ['get', 'jobs'], ['post', 'maintenance']]) {
      assert.equal((await api[m](`${BASE}/${p}`)).status, 401, p);
      assert.equal((await api[m](`${BASE}/${p}`).set(customer.auth)).status, 403, p);
    }
    assert.equal(await prisma.adminAction.count(), 0);
  });

  it('returns metrics with database health and user counts', async () => {
    const api = build();
    const admin = await signIn(prisma, config, { email: ADMIN });
    await signIn(prisma, config);
    const res = await api.get(`${BASE}/metrics`).set(admin.auth);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const d = res.body.data;
    assert.equal(d.database.ok, true);
    assert.ok(d.uptimeSeconds >= 0);
    assert.ok(d.memory.rssBytes > 0);
    const total = d.users.reduce((n, u) => n + u.count, 0);
    assert.equal(total, 2);
    assert.deepEqual(d.bookingsByStatus, {});
  });

  it('returns job counts by status and recent failures with clipped errors', async () => {
    const api = build();
    const admin = await signIn(prisma, config, { email: ADMIN });
    const agg = { aggregateType: 'TEST', aggregateId: admin.user.id, payload: {} };
    await prisma.outboxEvent.create({ data: { ...agg, eventType: 'x.ok', status: 'DISPATCHED' } });
    await prisma.outboxEvent.create({ data: { ...agg, eventType: 'x.bad', status: 'FAILED', attempts: 5, lastError: 'e'.repeat(500) } });
    const res = await api.get(`${BASE}/jobs`).set(admin.auth);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const { outbox, aiJobs, notificationDeliveries } = res.body.data;
    assert.equal(outbox.byStatus.FAILED, 1);
    assert.equal(outbox.byStatus.DISPATCHED, 1);
    assert.equal(outbox.recentFailures.length, 1);
    assert.equal(outbox.recentFailures[0].eventType, 'x.bad');
    assert.equal(outbox.recentFailures[0].lastError.length, 200);
    assert.deepEqual(aiJobs.recentFailures, []);
    assert.deepEqual(notificationDeliveries.byStatus, {});
  });

  it('runs maintenance with the admin JWT and audits the run', async () => {
    const api = build();
    const admin = await signIn(prisma, config, { email: ADMIN });
    const res = await api.post(`${BASE}/maintenance`).set(admin.auth);
    assert.equal(res.status, 202, JSON.stringify(res.body));
    assert.ok('notifications' in res.body.data);
    const actions = await prisma.adminAction.findMany();
    assert.equal(actions.length, 1);
    assert.equal(actions[0].action, 'MAINTENANCE_RUN');
    assert.equal(actions[0].targetType, 'SYSTEM');
    assert.equal(actions[0].actorId, admin.user.id);
    assert.equal(actions[0].after.ok, true);
  });

  it('audits a failed run and rethrows; 503 without a runner', async () => {
    const admin = await signIn(prisma, config, { email: ADMIN });
    const actor = { userId: admin.user.id };
    const failing = createSystemService({ prisma, runMaintenance: async () => { throw Object.assign(new Error('boom secret'), { code: 'X_FAIL' }); } });
    await assert.rejects(failing.maintenance(actor), /boom/);
    const [row] = await prisma.adminAction.findMany();
    assert.deepEqual({ ok: row.after.ok, error: row.after.error }, { ok: false, error: 'X_FAIL' });
    const none = createSystemService({ prisma });
    await assert.rejects(none.maintenance(actor), (e) => e.status === 503 || e.statusCode === 503);
  });
});
