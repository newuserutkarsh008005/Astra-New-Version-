// Owner Google Calendar connect flow against real PostgreSQL. Google is the in-process fake; no live calls.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { createGoogleOAuth, CALENDAR_CONNECT_SCOPE } from '../../../src/integrations/google/oauth.js';
import { createAuthService } from '../../../src/modules/auth/service.js';
import { decrypt } from '../../../src/core/security/crypto.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb } from '../../database/fixtures.js';
import { createFakeGoogle, FAKE_CLIENT } from '../../integrations/google/fake-google.js';

const OWNER = 'owner@example.test';
const OTHER_ASTRO = 'other-astro@example.test';
const ADMIN = 'admin@example.test';
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

describe('service: calendar owner guard', () => {
  it('rejects an ASTROLOGER principal whose email is not ASTROLOGER_EMAILS[0]', async () => {
    // Config allows one astrologer (R-AST-1), so this cannot be produced by sign-in; guard is defence in depth.
    const svc = createAuthService({ config: testConfig({ ASTROLOGER_EMAILS: OWNER }), prisma: null });
    const principal = { userId: 'u1', email: OTHER_ASTRO, roles: ['ASTROLOGER'] };
    await assert.rejects(svc.calendarStatus(principal), (e) => e.status === 403 || e.statusCode === 403);
  });
});

describe('adapter: calendar URL', () => {
  it('requests calendar.events, offline access, consent and S256', () => {
    const g = createGoogleOAuth({ ...FAKE_CLIENT, fetchImpl: async () => { throw new Error('no'); } });
    assert.equal(g.calendarConfigured, true);
    const url = new URL(g.buildCalendarAuthorizationUrl({ state: 's', codeChallenge: 'c', loginHint: OWNER }));
    assert.equal(url.searchParams.get('scope').includes(CALENDAR_CONNECT_SCOPE), true);
    assert.equal(url.searchParams.get('access_type'), 'offline');
    assert.equal(url.searchParams.get('prompt'), 'consent');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('redirect_uri'), FAKE_CLIENT.calendarRedirectUri);
    const plain = createGoogleOAuth({ ...FAKE_CLIENT, calendarRedirectUri: null, fetchImpl: async () => {} });
    assert.equal(plain.calendarConfigured, false);
  });
});

describe('owner Google Calendar connect (real PostgreSQL)', needsDb, () => {
  const prisma = openPrisma();
  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => resetDb(prisma));

  function build({ calendar = true } = {}) {
    const config = testConfig({ ASTROLOGER_EMAILS: OWNER, ADMIN_EMAILS: ADMIN });
    const fake = createFakeGoogle();
    const google = createGoogleOAuth({ ...FAKE_CLIENT, calendarRedirectUri: calendar ? FAKE_CLIENT.calendarRedirectUri : null, fetchImpl: fake.fetchImpl });
    const app = createApp({ config, logger: silentLogger(), db: okDb, prisma, google, limiters: createLimiters() });
    const api = request(app);

    async function login(email, sub) {
      const res = await api.post('/api/v1/auth/google/start').send({});
      const url = new URL(res.body.data.authorizationUrl);
      const code = fake.issueCode({ nonce: url.searchParams.get('nonce'), email, sub });
      const cb = await api.post('/api/v1/auth/google/callback').send({ code, state: url.searchParams.get('state'), binding: res.body.data.binding });
      assert.equal(cb.status, 200, JSON.stringify(cb.body));
      return cb.body.data;
    }

    async function startCal(token, body = { redirectPath: '/studio/calendar' }) {
      const res = await api.post('/api/v1/auth/google/calendar/start').set(bearer(token)).send(body);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return { state: new URL(res.body.data.authorizationUrl).searchParams.get('state'), binding: res.body.data.binding };
    }

    return { api, fake, config, login, startCal };
  }

  it('connects the owner, stores the encrypted refresh token, reports status and disconnects (twice)', async () => {
    const { api, fake, config, login, startCal } = build();
    const owner = await login(OWNER, 'sub-owner');
    assert.ok(owner.user.roles.includes('ASTROLOGER'));
    const s = await startCal(owner.accessToken);
    const code = fake.issueCalendarCode();
    const res = await api.post('/api/v1/auth/google/calendar/callback').set(bearer(owner.accessToken)).send({ code, ...s });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.data.connected, true);
    assert.equal(res.body.data.redirectPath, '/studio/calendar');
    assert.ok(res.body.data.scopes.includes(CALENDAR_CONNECT_SCOPE));

    const cred = await prisma.googleCredential.findUnique({ where: { userId: owner.user.id } });
    assert.notEqual(cred.refreshTokenEncrypted, 'fake-cal-refresh-not-real');
    assert.equal(decrypt(config.auth.tokenEncryptionKey, cred.refreshTokenEncrypted, `google_credential:${owner.user.id}`), 'fake-cal-refresh-not-real');
    assert.equal((await prisma.securityAuditLog.count({ where: { event: 'GOOGLE_CALENDAR_CONNECTED' } })), 1);

    // Replaying the same state fails.
    const replay = await api.post('/api/v1/auth/google/calendar/callback').set(bearer(owner.accessToken)).send({ code: fake.issueCalendarCode(), ...s });
    assert.equal(replay.status, 400);
    assert.equal(replay.body.error.code, 'OAUTH_STATE_INVALID');

    const status = await api.get('/api/v1/auth/google/calendar').set(bearer(owner.accessToken));
    assert.equal(status.status, 200);
    assert.equal(status.body.data.connected, true);

    const del = await api.delete('/api/v1/auth/google/calendar').set(bearer(owner.accessToken));
    assert.equal(del.status, 204);
    assert.deepEqual(fake.state.revoked, ['fake-cal-refresh-not-real']);
    assert.equal(await prisma.googleCredential.count(), 0);
    assert.equal((await api.delete('/api/v1/auth/google/calendar').set(bearer(owner.accessToken))).status, 204);
    assert.equal(fake.state.revoked.length, 1);
    const after = await api.get('/api/v1/auth/google/calendar').set(bearer(owner.accessToken));
    assert.deepEqual(after.body.data, { connected: false, scopes: [], connectedAt: null });
  });

  it('returns 403 for admin and customer, 401 unauthenticated', async () => {
    const { api, login } = build();
    const admin = await login(ADMIN, 'sub-admin');
    const customer = await login('c@example.test', 'sub-c');
    for (const t of [admin.accessToken, customer.accessToken]) {
      assert.equal((await api.get('/api/v1/auth/google/calendar').set(bearer(t))).status, 403);
      assert.equal((await api.post('/api/v1/auth/google/calendar/start').set(bearer(t)).send({})).status, 403);
      assert.equal((await api.delete('/api/v1/auth/google/calendar').set(bearer(t))).status, 403);
    }
    assert.equal((await api.get('/api/v1/auth/google/calendar')).status, 401);
    assert.equal((await api.post('/api/v1/auth/google/calendar/start').send({})).status, 401);
  });

  it('rejects a login state in the calendar flow', async () => {
    const { api, fake, login } = build();
    const owner = await login(OWNER, 'sub-owner');
    const start = await api.post('/api/v1/auth/google/start').send({});
    const state = new URL(start.body.data.authorizationUrl).searchParams.get('state');
    const res = await api.post('/api/v1/auth/google/calendar/callback').set(bearer(owner.accessToken))
      .send({ code: fake.issueCalendarCode(), state, binding: start.body.data.binding });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'OAUTH_STATE_INVALID');
  });

  it('returns CONNECT_FAILED without a refresh token or without the scope, and stores nothing', async () => {
    const { api, fake, login, startCal } = build();
    const owner = await login(OWNER, 'sub-owner');
    for (const overrides of [{ refresh_token: undefined }, { scope: 'openid email' }]) {
      const s = await startCal(owner.accessToken);
      const res = await api.post('/api/v1/auth/google/calendar/callback').set(bearer(owner.accessToken)).send({ code: fake.issueCalendarCode(overrides), ...s });
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.equal(res.body.error.code, 'CONNECT_FAILED');
    }
    assert.equal(await prisma.googleCredential.count(), 0);
    assert.equal(await prisma.securityAuditLog.count({ where: { event: 'GOOGLE_CALENDAR_CONNECT_FAILED' } }), 2);
  });

  it('returns 503 GOOGLE_UNAVAILABLE on a Google outage and AUTH_NOT_CONFIGURED without a redirect URI', async () => {
    const { api, fake, login, startCal } = build();
    const owner = await login(OWNER, 'sub-owner');
    const s = await startCal(owner.accessToken);
    fake.state.tokenFail = 503;
    const res = await api.post('/api/v1/auth/google/calendar/callback').set(bearer(owner.accessToken)).send({ code: fake.issueCalendarCode(), ...s });
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'GOOGLE_UNAVAILABLE');

    const off = build({ calendar: false });
    const o = await off.login(OWNER, 'sub-owner');
    const r = await off.api.post('/api/v1/auth/google/calendar/start').set(bearer(o.accessToken)).send({});
    assert.equal(r.status, 503);
    assert.equal(r.body.error.code, 'AUTH_NOT_CONFIGURED');
  });
});
