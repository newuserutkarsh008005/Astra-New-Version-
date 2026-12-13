// Phase 4: the owner-astrologer's profile (ADR 0004) against real PostgreSQL. Public read, own read
// and write, validation, role checks and hiding a suspended astrologer. Synthetic data only.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb } from '../../database/fixtures.js';
import { signIn } from '../sign-in.js';

const PUBLIC = '/api/v1/astrologer';
const OWN = '/api/v1/astrologer/profile';
const profile = (over = {}) => ({
  displayName: 'Test Astrologer',
  bio: 'Vedic astrology; career and relationships.',
  languages: ['English', 'Hindi'],
  ...over,
});

describe('astrologer profile (real PostgreSQL)', needsDb, () => {
  const prisma = openPrisma();
  const ASTRO = 'astro@example.test';
  const config = testConfig({ ASTROLOGER_EMAILS: ASTRO });

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => resetDb(prisma));

  const build = () =>
    request(createApp({ config, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now }));

  it('is 404 publicly and privately until the astrologer writes it, then public without ids or email', async () => {
    const api = build();
    const astro = await signIn(prisma, config, { email: ASTRO });

    assert.equal((await api.get(PUBLIC)).status, 404);
    assert.equal((await api.get(OWN).set(astro.auth)).status, 404);

    const put = await api.put(OWN).set(astro.auth).send(profile());
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.equal(put.body.data.displayName, 'Test Astrologer');

    const pub = await api.get(PUBLIC);
    assert.equal(pub.status, 200);
    assert.deepEqual(Object.keys(pub.body.data).sort(), ['bio', 'displayName', 'languages', 'updatedAt']);
    assert.deepEqual(pub.body.data.languages, ['English', 'Hindi']);
    assert.ok(!JSON.stringify(pub.body).includes(ASTRO), 'email is not exposed');
    assert.ok(!JSON.stringify(pub.body).includes(astro.user.id), 'user id is not exposed');

    const own = await api.get(OWN).set(astro.auth);
    assert.equal(own.status, 200);

    // A second PUT updates in place (one profile per user).
    const again = await api.put(OWN).set(astro.auth).send(profile({ bio: null, languages: ['Tamil'] }));
    assert.equal(again.status, 200);
    assert.equal(again.body.data.bio, null);
    assert.equal(await prisma.astrologerProfile.count(), 1);
  });

  it('validates the profile with 422', async () => {
    const api = build();
    const astro = await signIn(prisma, config, { email: ASTRO });
    const bad = [
      profile({ languages: ['English', 'english'] }),
      profile({ languages: [] }),
      profile({ displayName: 'x'.repeat(81) }),
      profile({ displayName: '   ' }),
      profile({ bio: 'x'.repeat(2001) }),
      { ...profile(), userId: astro.user.id },
      { bio: 'missing name and languages' },
    ];
    for (const body of bad) {
      const res = await api.put(OWN).set(astro.auth).send(body);
      assert.equal(res.status, 422, `${JSON.stringify(body).slice(0, 80)} → ${res.status}`);
    }
    assert.equal(await prisma.astrologerProfile.count(), 0);
  });

  it('lets only the astrologer read or write the own profile', async () => {
    const api = build();
    const customer = await signIn(prisma, config);
    assert.equal((await api.put(OWN).send(profile())).status, 401);
    assert.equal((await api.get(OWN)).status, 401);
    assert.equal((await api.put(OWN).set(customer.auth).send(profile())).status, 403);
    assert.equal((await api.get(OWN).set(customer.auth)).status, 403);
    assert.equal(await prisma.astrologerProfile.count(), 0);
  });

  it('hides the public profile while the astrologer is suspended, and when none is configured', async () => {
    const api = build();
    const astro = await signIn(prisma, config, { email: ASTRO });
    assert.equal((await api.put(OWN).set(astro.auth).send(profile())).status, 200);
    assert.equal((await api.get(PUBLIC)).status, 200);

    await prisma.user.update({ where: { id: astro.user.id }, data: { status: 'SUSPENDED' } });
    assert.equal((await api.get(PUBLIC)).status, 404);

    await prisma.user.update({ where: { id: astro.user.id }, data: { status: 'ACTIVE' } });
    const unconfigured = testConfig({ ASTROLOGER_EMAILS: '' });
    const other = request(
      createApp({ config: unconfigured, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now }),
    );
    assert.equal((await other.get(PUBLIC)).status, 404);
  });
});
