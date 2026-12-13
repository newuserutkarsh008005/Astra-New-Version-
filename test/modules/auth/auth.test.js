// Phase 3 acceptance against real PostgreSQL: Google sign-in, refresh rotation and reuse detection,
// logout, session management, profile, and log redaction. Google is the in-process fake; no live calls.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { createGoogleOAuth } from '../../../src/integrations/google/oauth.js';
import { needsDb, testConfig, silentLogger, captureLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb, createUser } from '../../database/fixtures.js';
import { createFakeGoogle, FAKE_CLIENT } from '../../integrations/google/fake-google.js';

const MINUTE = 60_000;

describe('auth and users (real PostgreSQL)', needsDb, () => {
  const prisma = openPrisma();

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => resetDb(prisma));

  /** A fresh app with its own clock, fake Google and rate-limit counters. */
  function build({ config = testConfig(), logger = silentLogger(), withGoogle = true } = {}) {
    const clock = { t: Date.now() };
    const now = () => clock.t;
    const fake = createFakeGoogle({ now });
    const google = withGoogle ? createGoogleOAuth({ ...FAKE_CLIENT, fetchImpl: fake.fetchImpl, now }) : null;
    const app = createApp({ config, logger, db: okDb, prisma, google, limiters: createLimiters({ now }), now });
    const api = request(app);

    async function start(body = {}) {
      const res = await api.post('/api/v1/auth/google/start').send(body);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const url = new URL(res.body.data.authorizationUrl);
      return {
        res,
        state: url.searchParams.get('state'),
        nonce: url.searchParams.get('nonce'),
        binding: res.body.data.binding,
      };
    }

    /** Full sign-in; returns the callback response. */
    async function login(claims = {}, { mutate } = {}) {
      const s = await start();
      const code = fake.issueCode({ nonce: s.nonce, ...claims });
      const body = { code, state: s.state, binding: s.binding, ...(mutate ? mutate(s) : {}) };
      return api.post('/api/v1/auth/google/callback').send(body);
    }

    async function loginOk(claims) {
      const res = await login(claims);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return res.body.data;
    }

    return { api, fake, clock, start, login, loginOk };
  }

  const bearer = (token) => ({ Authorization: `Bearer ${token}` });
  const auditEvents = async (event) => prisma.securityAuditLog.findMany({ where: { event }, orderBy: { createdAt: 'asc' } });

  describe('POST /auth/google/start', () => {
    it('returns an authorization URL with state, nonce and PKCE, plus a binding, and is not cached', async () => {
      const { start } = build();
      const s = await start();
      assert.equal(s.res.headers['cache-control'], 'no-store');
      const url = new URL(s.res.body.data.authorizationUrl);
      assert.equal(url.searchParams.get('client_id'), FAKE_CLIENT.clientId);
      assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
      assert.ok(url.searchParams.get('code_challenge'));
      assert.match(url.searchParams.get('scope'), /openid/);
      assert.doesNotMatch(url.searchParams.get('scope'), /calendar|meet/i);
      assert.ok(s.state && s.nonce && s.binding);
      assert.notEqual(s.state, s.binding);

      // Only hashes are stored.
      const [row] = await prisma.oAuthState.findMany();
      assert.notEqual(row.stateHash, s.state);
      assert.notEqual(row.nonceHash, s.nonce);
      assert.notEqual(row.bindingHash, s.binding);
    });

    it('rejects an open-redirect path and unknown fields with 422', async () => {
      const { api } = build();
      for (const body of [{ redirectPath: '//evil.example' }, { redirectPath: 'https://evil.example' }, { redirectPath: '/\\evil' }, { extra: 1 }]) {
        const res = await api.post('/api/v1/auth/google/start').send(body);
        assert.equal(res.status, 422, JSON.stringify(body));
        assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      }
    });

    it('returns 503 AUTH_NOT_CONFIGURED for start and callback when Google is not configured', async () => {
      const { api } = build({ withGoogle: false });
      const a = await api.post('/api/v1/auth/google/start').send({});
      assert.equal(a.status, 503);
      assert.equal(a.body.error.code, 'AUTH_NOT_CONFIGURED');
      const b = await api.post('/api/v1/auth/google/callback').send({ code: 'x', state: 'a'.repeat(32), binding: 'b'.repeat(32) });
      assert.equal(b.status, 503);
      assert.equal(b.body.error.code, 'AUTH_NOT_CONFIGURED');
    });
  });

  describe('POST /auth/google/callback', () => {
    it('creates a CUSTOMER, a session and a token pair, returns the redirect path, and audits LOGIN_SUCCESS', async () => {
      const { api, fake } = build();
      const s = await (async () => {
        const res = await api.post('/api/v1/auth/google/start').send({ redirectPath: '/dashboard' });
        const url = new URL(res.body.data.authorizationUrl);
        return { state: url.searchParams.get('state'), nonce: url.searchParams.get('nonce'), binding: res.body.data.binding };
      })();
      const code = fake.issueCode({ nonce: s.nonce });
      const res = await api.post('/api/v1/auth/google/callback').send({ code, state: s.state, binding: s.binding });

      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.headers['cache-control'], 'no-store');
      const d = res.body.data;
      assert.ok(d.accessToken && d.refreshToken);
      assert.equal(d.redirectPath, '/dashboard');
      assert.equal(d.user.email, 'person@example.test');
      assert.equal(d.user.primaryRole, 'CUSTOMER');
      assert.deepEqual(d.user.roles, ['CUSTOMER']);
      assert.equal(d.user.googleSub, undefined, 'internal identifiers are not exposed');

      const users = await prisma.user.findMany();
      assert.equal(users.length, 1);
      assert.equal(users[0].googleSub, 'google-sub-1');
      const sessions = await prisma.session.findMany();
      assert.equal(sessions.length, 1);
      const tokens = await prisma.refreshToken.findMany();
      assert.equal(tokens.length, 1);
      assert.notEqual(tokens[0].tokenHash, d.refreshToken, 'refresh tokens are stored hashed');

      const [ok] = await auditEvents('LOGIN_SUCCESS');
      assert.equal(ok.userId, users[0].id);
      assert.equal(ok.metadata.newUser, true);
    });

    it('signs the same Google account in to the same user on a second login', async () => {
      const { loginOk } = build();
      const a = await loginOk();
      const b = await loginOk({ name: 'Renamed Person' });
      assert.equal(a.user.id, b.user.id);
      assert.equal(await prisma.user.count(), 1);
      assert.equal(await prisma.session.count(), 2);
    });

    it('rejects a missing, unknown or malformed state with 400 OAUTH_STATE_INVALID', async () => {
      const { login, api } = build();
      const unknown = await login({}, { mutate: () => ({ state: 'u'.repeat(43) }) });
      assert.equal(unknown.status, 400);
      assert.equal(unknown.body.error.code, 'OAUTH_STATE_INVALID');

      const missing = await api.post('/api/v1/auth/google/callback').send({ code: 'c', binding: 'b'.repeat(32) });
      assert.equal(missing.status, 422);

      const audits = await auditEvents('OAUTH_STATE_INVALID');
      assert.equal(audits.length, 1);
      assert.equal(audits[0].metadata.reason, 'state');
    });

    it('rejects an expired state', async () => {
      const { api, fake, clock, start } = build();
      const s = await start();
      clock.t += 11 * MINUTE;
      const code = fake.issueCode({ nonce: s.nonce });
      const res = await api.post('/api/v1/auth/google/callback').send({ code, state: s.state, binding: s.binding });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'OAUTH_STATE_INVALID');
      assert.equal(fake.state.calls.token, 0, 'Google is not called for an invalid state');
    });

    it('rejects a replayed state, even with a fresh code', async () => {
      const { api, fake, start } = build();
      const s = await start();
      const first = await api.post('/api/v1/auth/google/callback')
        .send({ code: fake.issueCode({ nonce: s.nonce }), state: s.state, binding: s.binding });
      assert.equal(first.status, 200);
      const replay = await api.post('/api/v1/auth/google/callback')
        .send({ code: fake.issueCode({ nonce: s.nonce }), state: s.state, binding: s.binding });
      assert.equal(replay.status, 400);
      assert.equal(replay.body.error.code, 'OAUTH_STATE_INVALID');
    });

    it('allows exactly one of two concurrent callbacks with the same state', async () => {
      const { api, fake, start } = build();
      const s = await start();
      const results = await Promise.all([1, 2].map(() => api.post('/api/v1/auth/google/callback')
        .send({ code: fake.issueCode({ nonce: s.nonce }), state: s.state, binding: s.binding })));
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
    });

    it('rejects a wrong binding (state used from another browser) and burns the state', async () => {
      const { api, fake, start } = build();
      const s = await start();
      const wrong = await api.post('/api/v1/auth/google/callback')
        .send({ code: fake.issueCode({ nonce: s.nonce }), state: s.state, binding: 'x'.repeat(43) });
      assert.equal(wrong.status, 400);
      assert.equal(wrong.body.error.code, 'OAUTH_STATE_INVALID');
      const [audit] = await auditEvents('OAUTH_STATE_INVALID');
      assert.equal(audit.metadata.reason, 'binding');

      const retry = await api.post('/api/v1/auth/google/callback')
        .send({ code: fake.issueCode({ nonce: s.nonce }), state: s.state, binding: s.binding });
      assert.equal(retry.status, 400, 'the state is single-use even after a failed binding check');
    });

    it('rejects an ID token whose nonce does not match with 400 LOGIN_FAILED', async () => {
      const { login } = build();
      const res = await login({ nonce: 'not-the-nonce-we-issued' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'LOGIN_FAILED');
      const [audit] = await auditEvents('LOGIN_FAILED');
      assert.equal(audit.metadata.reason, 'id_token_nonce');
      assert.equal(await prisma.user.count(), 0);
    });

    it('rejects an unverified email and an unknown code with 400 LOGIN_FAILED', async () => {
      const { login, api, start } = build();
      const unverified = await login({ email_verified: false });
      assert.equal(unverified.status, 400);
      assert.equal(unverified.body.error.code, 'LOGIN_FAILED');

      const s = await start();
      const unknown = await api.post('/api/v1/auth/google/callback').send({ code: 'never-issued', state: s.state, binding: s.binding });
      assert.equal(unknown.status, 400);
      assert.equal(unknown.body.error.code, 'LOGIN_FAILED');
    });

    it('returns 503 GOOGLE_UNAVAILABLE when Google cannot be reached or fails', async () => {
      for (const failure of ['network', 500]) {
        const { login, fake } = build();
        fake.state.tokenFail = failure;
        const res = await login();
        assert.equal(res.status, 503, String(failure));
        assert.equal(res.body.error.code, 'GOOGLE_UNAVAILABLE');
      }
      assert.equal(await prisma.user.count(), 0);
    });

    it('refuses a suspended account with 403 ACCOUNT_DISABLED and audits LOGIN_REFUSED', async () => {
      await createUser(prisma, { googleSub: 'google-sub-1', email: 'person@example.test', status: 'SUSPENDED' });
      const { login } = build();
      const res = await login();
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'ACCOUNT_DISABLED');
      assert.equal((await auditEvents('LOGIN_REFUSED')).length, 1);
      assert.equal(await prisma.session.count(), 0);
    });

    it('returns 409 EMAIL_IN_USE when another Google account already owns the email', async () => {
      await createUser(prisma, { googleSub: 'another-google-sub', email: 'person@example.test' });
      const { login } = build();
      const res = await login();
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'EMAIL_IN_USE');
      assert.equal(await prisma.session.count(), 0);
    });

    it('rate-limits the callback per IP with 429', async () => {
      const { api } = build();
      const body = { code: 'c', state: 's'.repeat(32), binding: 'b'.repeat(32) };
      const statuses = [];
      for (let i = 0; i < 11; i += 1) statuses.push((await api.post('/api/v1/auth/google/callback').send(body)).status);
      assert.equal(statuses.filter((s) => s === 429).length, 1);
      assert.equal(statuses.at(-1), 429);
    });
  });

  describe('roles', () => {
    it('applies ADMIN_EMAILS at the next login and audits ROLE_CHANGED', async () => {
      await build().loginOk();
      const admin = build({ config: testConfig({ ADMIN_EMAILS: 'person@example.test' }) });
      const d = await admin.loginOk();
      assert.equal(d.user.primaryRole, 'ADMIN');
      const [changed] = await auditEvents('ROLE_CHANGED');
      assert.deepEqual(changed.metadata, { from: 'CUSTOMER', to: 'ADMIN', source: 'login' });
    });

    it('applies a role change at refresh', async () => {
      const first = await build().loginOk();
      const admin = build({ config: testConfig({ ADMIN_EMAILS: 'person@example.test' }) });
      const res = await admin.api.post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.data.user.primaryRole, 'ADMIN');
      const [changed] = await auditEvents('ROLE_CHANGED');
      assert.equal(changed.metadata.source, 'refresh');
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotates the refresh token; the old one is rejected and its reuse revokes the session', async () => {
      const { api, clock, loginOk } = build();
      const first = await loginOk();
      clock.t += 1000; // access tokens carry no jti: same sub, sid and second give the same JWT

      const rotated = await api.post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken });
      assert.equal(rotated.status, 200, JSON.stringify(rotated.body));
      assert.equal(rotated.headers['cache-control'], 'no-store');
      const second = rotated.body.data;
      assert.notEqual(second.refreshToken, first.refreshToken);
      assert.notEqual(second.accessToken, first.accessToken);

      // Reuse of the rotated token: rejected, and the whole session is revoked.
      const reuse = await api.post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken });
      assert.equal(reuse.status, 401);
      assert.equal(reuse.body.error.code, 'INVALID_REFRESH_TOKEN');
      const [audit] = await auditEvents('REFRESH_TOKEN_REUSE');
      assert.ok(audit);

      const afterReuse = await api.post('/api/v1/auth/refresh').send({ refreshToken: second.refreshToken });
      assert.equal(afterReuse.status, 401, 'the newest token dies with the session');
      const me = await api.get('/api/v1/users/me').set(bearer(second.accessToken));
      assert.equal(me.status, 401, 'access tokens of a revoked session stop working');

      const [session] = await prisma.session.findMany();
      assert.ok(session.revokedAt);
      assert.equal(session.revokeReason, 'REFRESH_TOKEN_REUSE');
    });

    it('lets exactly one of two concurrent refreshes with the same token succeed', async () => {
      const { api, loginOk } = build();
      const { refreshToken } = await loginOk();
      const results = await Promise.all([1, 2].map(() => api.post('/api/v1/auth/refresh').send({ refreshToken })));
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
    });

    it('rejects an unknown or malformed token', async () => {
      const { api } = build();
      const unknown = await api.post('/api/v1/auth/refresh').send({ refreshToken: 'z'.repeat(43) });
      assert.equal(unknown.status, 401);
      assert.equal(unknown.body.error.code, 'INVALID_REFRESH_TOKEN');
      const malformed = await api.post('/api/v1/auth/refresh').send({ refreshToken: 'short' });
      assert.equal(malformed.status, 422);
    });

    it('rejects refresh after the 30-day session expires', async () => {
      const { api, clock, loginOk } = build();
      const { refreshToken } = await loginOk();
      clock.t += 31 * 24 * 60 * MINUTE;
      const res = await api.post('/api/v1/auth/refresh').send({ refreshToken });
      assert.equal(res.status, 401);
    });

    it('refuses refresh for a suspended user with 403', async () => {
      const { api, loginOk } = build();
      const d = await loginOk();
      await prisma.user.update({ where: { id: d.user.id }, data: { status: 'SUSPENDED' } });
      const res = await api.post('/api/v1/auth/refresh').send({ refreshToken: d.refreshToken });
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'ACCOUNT_DISABLED');
    });
  });

  describe('access tokens', () => {
    it('rejects a missing, malformed, tampered or expired access token with 401', async () => {
      const { api, clock, loginOk } = build();
      const { accessToken } = await loginOk();

      assert.equal((await api.get('/api/v1/users/me')).status, 401);
      assert.equal((await api.get('/api/v1/users/me').set(bearer('not.a.jwt'))).status, 401);
      assert.equal((await api.get('/api/v1/users/me').set({ Authorization: `Basic ${accessToken}` })).status, 401);
      const [h, p, sig] = accessToken.split('.');
      const tampered = `${h}.${p}.${sig.slice(0, -2)}${sig.endsWith('AA') ? 'BB' : 'AA'}`;
      assert.equal((await api.get('/api/v1/users/me').set(bearer(tampered))).status, 401);

      assert.equal((await api.get('/api/v1/users/me').set(bearer(accessToken))).status, 200);
      clock.t += 16 * MINUTE;
      const expired = await api.get('/api/v1/users/me').set(bearer(accessToken));
      assert.equal(expired.status, 401);
      assert.equal(expired.body.error.code, 'UNAUTHORIZED');
    });

    it('rejects a token signed with another secret', async () => {
      const { loginOk } = build();
      const { accessToken } = await loginOk();
      const other = build({ config: testConfig({ JWT_ACCESS_SECRET: 'q'.repeat(43) }) });
      assert.equal((await other.api.get('/api/v1/users/me').set(bearer(accessToken))).status, 401);
    });

    it('blocks a suspended user immediately, even with a valid access token', async () => {
      const { api, loginOk } = build();
      const d = await loginOk();
      await prisma.user.update({ where: { id: d.user.id }, data: { status: 'SUSPENDED' } });
      const res = await api.get('/api/v1/users/me').set(bearer(d.accessToken));
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'ACCOUNT_DISABLED');
    });
  });

  describe('logout and sessions', () => {
    it('logout revokes the current session only', async () => {
      const { api, loginOk } = build();
      const a = await loginOk();
      const b = await loginOk();
      const out = await api.post('/api/v1/auth/logout').set(bearer(a.accessToken));
      assert.equal(out.status, 204);
      assert.equal((await api.get('/api/v1/users/me').set(bearer(a.accessToken))).status, 401);
      assert.equal((await api.post('/api/v1/auth/refresh').send({ refreshToken: a.refreshToken })).status, 401);
      assert.equal((await api.get('/api/v1/users/me').set(bearer(b.accessToken))).status, 200);
      assert.equal((await auditEvents('LOGOUT')).length, 1);
    });

    it('logout-all revokes every session of the user', async () => {
      const { api, loginOk } = build();
      const a = await loginOk();
      const b = await loginOk();
      assert.equal((await api.post('/api/v1/auth/logout-all').set(bearer(a.accessToken))).status, 204);
      for (const d of [a, b]) {
        assert.equal((await api.get('/api/v1/users/me').set(bearer(d.accessToken))).status, 401);
        assert.equal((await api.post('/api/v1/auth/refresh').send({ refreshToken: d.refreshToken })).status, 401);
      }
      const [audit] = await auditEvents('LOGOUT_ALL');
      assert.equal(audit.metadata.sessions, 2);
    });

    it('lists active sessions and marks the current one', async () => {
      const { api, loginOk } = build();
      const a = await loginOk();
      await loginOk();
      const res = await api.get('/api/v1/auth/sessions').set(bearer(a.accessToken));
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 2);
      assert.equal(res.body.data.filter((s) => s.current).length, 1);
      for (const s of res.body.data) {
        assert.deepEqual(Object.keys(s).sort(), ['createdAt', 'current', 'expiresAt', 'id', 'ip', 'lastUsedAt', 'userAgent']);
      }
    });

    it('revokes one of the user\'s own sessions, but not another user\'s (404)', async () => {
      const { api, loginOk } = build();
      const a = await loginOk();
      const b = await loginOk();
      const other = await loginOk({ sub: 'google-sub-2', email: 'other@example.test' });
      const otherSession = (await prisma.session.findFirst({ where: { userId: other.user.id } })).id;

      const cross = await api.delete(`/api/v1/auth/sessions/${otherSession}`).set(bearer(a.accessToken));
      assert.equal(cross.status, 404);
      assert.equal((await api.get('/api/v1/users/me').set(bearer(other.accessToken))).status, 200);

      assert.equal((await api.delete(`/api/v1/auth/sessions/${randomUUID()}`).set(bearer(a.accessToken))).status, 404);
      assert.equal((await api.delete('/api/v1/auth/sessions/not-a-uuid').set(bearer(a.accessToken))).status, 422);

      const list = await api.get('/api/v1/auth/sessions').set(bearer(a.accessToken));
      const bSession = list.body.data.find((s) => !s.current).id;
      assert.equal((await api.delete(`/api/v1/auth/sessions/${bSession}`).set(bearer(a.accessToken))).status, 204);
      assert.equal((await api.get('/api/v1/users/me').set(bearer(b.accessToken))).status, 401);
      assert.equal((await api.get('/api/v1/users/me').set(bearer(a.accessToken))).status, 200);
      assert.equal((await auditEvents('SESSION_REVOKED')).length, 1);
    });

    it('requires authentication for every session endpoint', async () => {
      const { api } = build();
      const checks = [
        api.post('/api/v1/auth/logout'),
        api.post('/api/v1/auth/logout-all'),
        api.get('/api/v1/auth/sessions'),
        api.delete(`/api/v1/auth/sessions/${randomUUID()}`),
        api.get('/api/v1/users/me'),
        api.patch('/api/v1/users/me').send({ displayName: 'x' }),
      ];
      for (const res of await Promise.all(checks)) assert.equal(res.status, 401);
    });
  });

  describe('GET and PATCH /users/me', () => {
    it('returns and updates the caller\'s own profile', async () => {
      const { api, loginOk } = build();
      const d = await loginOk();
      const me = await api.get('/api/v1/users/me').set(bearer(d.accessToken));
      assert.equal(me.status, 200);
      assert.equal(me.body.data.id, d.user.id);
      assert.equal(me.body.data.displayName, 'Test Person');

      const patched = await api.patch('/api/v1/users/me').set(bearer(d.accessToken))
        .send({ displayName: '  New Name  ', phone: '+919876543210', timezone: 'Asia/Kolkata' });
      assert.equal(patched.status, 200, JSON.stringify(patched.body));
      assert.equal(patched.body.data.displayName, 'New Name');
      assert.equal(patched.body.data.phone, '+919876543210');
      assert.equal(patched.body.data.timezone, 'Asia/Kolkata');

      const cleared = await api.patch('/api/v1/users/me').set(bearer(d.accessToken)).send({ phone: null });
      assert.equal(cleared.status, 200);
      assert.equal(cleared.body.data.phone, null);
    });

    it('rejects invalid profile updates with 422 and never lets a user change roles or email', async () => {
      const { api, loginOk } = build();
      const d = await loginOk();
      const bad = [{}, { phone: '98765' }, { timezone: 'Mars/Base' }, { displayName: '' }, { role: 'ADMIN' }, { email: 'x@example.test' }];
      for (const body of bad) {
        const res = await api.patch('/api/v1/users/me').set(bearer(d.accessToken)).send(body);
        assert.equal(res.status, 422, JSON.stringify(body));
      }
      const user = await prisma.user.findUnique({ where: { id: d.user.id } });
      assert.equal(user.role, 'CUSTOMER');
      assert.equal(user.email, 'person@example.test');
    });
  });

  describe('log redaction', () => {
    it('never writes tokens, codes, bindings or state to the logs', async () => {
      const { logger, lines } = captureLogger('debug');
      const { api, fake, start } = build({ logger });
      const s = await start();
      const code = fake.issueCode({ nonce: s.nonce });
      const cb = await api.post('/api/v1/auth/google/callback').send({ code, state: s.state, binding: s.binding });
      assert.equal(cb.status, 200);
      const { accessToken, refreshToken } = cb.body.data;
      const r = await api.post('/api/v1/auth/refresh').send({ refreshToken });
      await api.get('/api/v1/users/me').set(bearer(r.body.data.accessToken));
      await api.post('/api/v1/auth/refresh').send({ refreshToken }); // reuse: error path
      await api.post('/api/v1/auth/google/callback').send({ code, state: s.state, binding: s.binding }); // replay

      assert.ok(lines.length > 0, 'logs were captured');
      const text = JSON.stringify(lines);
      for (const secret of [accessToken, refreshToken, r.body.data.accessToken, r.body.data.refreshToken, code, s.state, s.nonce, s.binding]) {
        assert.equal(text.includes(secret), false, 'a secret value leaked into the logs');
      }
      assert.equal(/authorization/i.test(text), false, 'request headers are not logged');
    });
  });
});
