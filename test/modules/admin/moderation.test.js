// Phase 4: admin moderation (suspend / reactivate / list users) against real PostgreSQL. Checks that a
// suspension revokes sessions, writes admin_actions and a security audit row in one transaction, and
// that the suspended user is locked out. Synthetic data only.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb, createUser } from '../../database/fixtures.js';
import { signIn, tokenFor } from '../sign-in.js';

const USERS = '/api/v1/admin/users';
const suspend = (id) => `${USERS}/${id}/suspend`;
const reactivate = (id) => `${USERS}/${id}/reactivate`;

describe('admin moderation (real PostgreSQL)', needsDb, () => {
  const prisma = openPrisma();
  const ADMIN = 'admin@example.test';
  const ADMIN2 = 'admin2@example.test';
  const config = testConfig({ ADMIN_EMAILS: `${ADMIN},${ADMIN2}` });

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => resetDb(prisma));

  const build = () =>
    request(createApp({ config, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now }));

  it('rejects unauthenticated callers with 401 and non-admins with 403', async () => {
    const api = build();
    const customer = await signIn(prisma, config);
    assert.equal((await api.get(USERS)).status, 401);
    assert.equal((await api.get(USERS).set(customer.auth)).status, 403);
    const res = await api.post(suspend(customer.user.id)).set(customer.auth).send({ reason: 'x' });
    assert.equal(res.status, 403);
    assert.equal((await prisma.user.findUnique({ where: { id: customer.user.id } })).status, 'ACTIVE');
  });

  it('lists users newest first with cursor pagination and a status filter', async () => {
    const api = build();
    const admin = await signIn(prisma, config, { email: ADMIN });
    const t0 = Date.now() - 60_000;
    for (let i = 0; i < 4; i += 1) {
      await createUser(prisma, { createdAt: new Date(t0 + i * 1000), status: i === 0 ? 'SUSPENDED' : 'ACTIVE' });
    }

    const first = await api.get(`${USERS}?limit=2`).set(admin.auth);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.data.length, 2);
    assert.equal(first.body.data[0].email, ADMIN, 'newest first');
    assert.ok(first.body.meta.nextCursor);
    for (const u of first.body.data) {
      assert.deepEqual(Object.keys(u).sort(), [
        'createdAt', 'displayName', 'email', 'id', 'lastLoginAt', 'role', 'status', 'suspendedReason',
      ]);
    }

    const seen = new Set(first.body.data.map((u) => u.id));
    let cursor = first.body.meta.nextCursor;
    while (cursor) {
      const page = await api.get(`${USERS}?limit=2&cursor=${encodeURIComponent(cursor)}`).set(admin.auth);
      assert.equal(page.status, 200);
      for (const u of page.body.data) {
        assert.ok(!seen.has(u.id), 'no duplicates across pages');
        seen.add(u.id);
      }
      cursor = page.body.meta.nextCursor;
    }
    assert.equal(seen.size, 5);

    const suspended = await api.get(`${USERS}?status=SUSPENDED`).set(admin.auth);
    assert.equal(suspended.body.data.length, 1);
    assert.equal(suspended.body.data[0].status, 'SUSPENDED');

    assert.equal((await api.get(`${USERS}?cursor=not-a-cursor`).set(admin.auth)).status, 400);
    assert.equal((await api.get(`${USERS}?limit=0`).set(admin.auth)).status, 422);
    assert.equal((await api.get(`${USERS}?status=NOPE`).set(admin.auth)).status, 422);
  });

  it('suspends a user: revokes sessions, records admin action and audit, and locks the user out', async () => {
    const api = build();
    const admin = await signIn(prisma, config, { email: ADMIN });
    const target = await signIn(prisma, config);
    assert.equal((await api.get('/api/v1/customers/me/charts').set(target.auth)).status, 200);

    const res = await api
      .post(suspend(target.user.id))
      .set(admin.auth)
      .set('User-Agent', 'moderation-test')
      .send({ reason: 'Abusive messages' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.user.status, 'SUSPENDED');
    assert.equal(res.body.data.user.suspendedReason, 'Abusive messages');
    assert.equal(res.body.data.sessionsRevoked, 1);

    const session = await prisma.session.findUnique({ where: { id: target.session.id } });
    assert.ok(session.revokedAt);
    assert.equal(session.revokeReason, 'ADMIN_SUSPENDED');

    const actions = await prisma.adminAction.findMany({ where: { targetId: target.user.id } });
    assert.equal(actions.length, 1);
    assert.equal(actions[0].actorId, admin.user.id);
    assert.equal(actions[0].action, 'USER_SUSPENDED');
    assert.equal(actions[0].targetType, 'USER');
    assert.deepEqual(actions[0].before, { status: 'ACTIVE' });
    assert.deepEqual(actions[0].after, { status: 'SUSPENDED' });
    assert.equal(actions[0].reason, 'Abusive messages');

    const audit = await prisma.securityAuditLog.findMany({ where: { userId: target.user.id, event: 'USER_SUSPENDED' } });
    assert.equal(audit.length, 1);
    assert.equal(audit[0].metadata.actorId, admin.user.id);
    assert.equal(audit[0].metadata.sessionsRevoked, 1);
    assert.equal(audit[0].userAgent, 'moderation-test');

    // The old token's session is revoked → 401.
    assert.equal((await api.get('/api/v1/customers/me/charts').set(target.auth)).status, 401);

    // Even a fresh session for the suspended user is refused.
    const fresh = await tokenFor(prisma, config, target.user);
    const locked = await api.get('/api/v1/customers/me/charts').set(fresh.auth);
    assert.equal(locked.status, 403);
    assert.equal(locked.body.error.code, 'ACCOUNT_DISABLED');

    // Suspending again is an invalid transition, and records nothing more.
    const again = await api.post(suspend(target.user.id)).set(admin.auth).send({ reason: 'again' });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'INVALID_STATUS_TRANSITION');
    assert.equal(await prisma.adminAction.count({ where: { targetId: target.user.id } }), 1);
  });

  it('reactivates a suspended user and refuses to reactivate an active one', async () => {
    const api = build();
    const admin = await signIn(prisma, config, { email: ADMIN });
    const target = await signIn(prisma, config);
    assert.equal((await api.post(suspend(target.user.id)).set(admin.auth).send({ reason: 'spam' })).status, 200);

    const res = await api.post(reactivate(target.user.id)).set(admin.auth).send({});
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.user.status, 'ACTIVE');
    assert.equal(res.body.data.user.suspendedReason, null);
    assert.equal(res.body.data.sessionsRevoked, 0);

    const audit = await prisma.securityAuditLog.count({ where: { userId: target.user.id, event: 'USER_REACTIVATED' } });
    assert.equal(audit, 1);
    const action = await prisma.adminAction.findFirst({ where: { targetId: target.user.id, action: 'USER_REACTIVATED' } });
    assert.deepEqual(action.before, { status: 'SUSPENDED' });
    assert.deepEqual(action.after, { status: 'ACTIVE' });

    // Revoked sessions stay revoked; the user signs in again to get a new one.
    assert.equal((await api.get('/api/v1/customers/me/charts').set(target.auth)).status, 401);
    const back = await tokenFor(prisma, config, target.user);
    assert.equal((await api.get('/api/v1/customers/me/charts').set(back.auth)).status, 200);

    const twice = await api.post(reactivate(target.user.id)).set(admin.auth).send({});
    assert.equal(twice.status, 409);
    assert.equal(twice.body.error.code, 'INVALID_STATUS_TRANSITION');
  });

  it('refuses self-moderation, protected admins, unknown or malformed ids and missing reasons', async () => {
    const api = build();
    const admin = await signIn(prisma, config, { email: ADMIN });
    const admin2 = await signIn(prisma, config, { email: ADMIN2 });
    const target = await signIn(prisma, config);

    const self = await api.post(suspend(admin.user.id)).set(admin.auth).send({ reason: 'x' });
    assert.equal(self.status, 409);
    assert.equal(self.body.error.code, 'CANNOT_MODERATE_SELF');

    const other = await api.post(suspend(admin2.user.id)).set(admin.auth).send({ reason: 'x' });
    assert.equal(other.status, 409);
    assert.equal(other.body.error.code, 'PROTECTED_ACCOUNT');

    assert.equal((await api.post(suspend(randomUUID())).set(admin.auth).send({ reason: 'x' })).status, 404);
    assert.equal((await api.post(reactivate(randomUUID())).set(admin.auth).send({})).status, 404);

    const malformed = await api.post(suspend('not-a-uuid')).set(admin.auth).send({ reason: 'x' });
    assert.ok(malformed.status === 400 || malformed.status === 422, String(malformed.status));

    assert.equal((await api.post(suspend(target.user.id)).set(admin.auth).send({})).status, 422);
    assert.equal((await api.post(suspend(target.user.id)).set(admin.auth).send({ reason: '   ' })).status, 422);
    assert.equal((await api.post(suspend(target.user.id)).set(admin.auth).send({ reason: 'x', status: 'DELETED' })).status, 422);

    for (const id of [admin.user.id, admin2.user.id, target.user.id]) {
      assert.equal((await prisma.user.findUnique({ where: { id } })).status, 'ACTIVE');
    }
    assert.equal(await prisma.adminAction.count(), 0);
  });
});
