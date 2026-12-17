// HTTP layer for the owner report attachment upload: auth, owner-only, raw PDF body. Synthetic data only.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb } from '../../database/fixtures.js';
import { signIn } from '../sign-in.js';

describe('report attachment route (real PostgreSQL)', needsDb, () => {
  const prisma = openPrisma();
  const OWNER = 'owner@example.test';
  const config = testConfig({ ASTROLOGER_EMAILS: OWNER });
  const storage = { bucket: 'test', uploads: [], async upload(o) { this.uploads.push(o); }, async signedUrl({ key }) { return `https://files.example.test/${key}`; } };

  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => resetDb(prisma));

  const build = () =>
    request(createApp({ config, logger: silentLogger(), db: okDb, prisma, google: null, storage, limiters: createLimiters(), now: Date.now }));
  const url = () => `/api/v1/reports/${randomUUID()}/attachment`;
  const pdf = Buffer.from('%PDF-1.4 test');

  it('401 without auth, 403 for customers', async () => {
    const api = build();
    assert.equal((await api.put(url()).set('content-type', 'application/pdf').send(pdf)).status, 401);
    const customer = await signIn(prisma, config);
    assert.equal((await api.put(url()).set(customer.auth).set('content-type', 'application/pdf').send(pdf)).status, 403);
  });

  it('owner: 400 for a non-PDF body, 404 for an unknown report', async () => {
    const api = build();
    const owner = await signIn(prisma, config, { email: OWNER });
    const bad = await api.put(url()).set(owner.auth).set('content-type', 'application/pdf').send(Buffer.from('not a pdf'));
    assert.equal(bad.status, 400, JSON.stringify(bad.body));
    assert.equal((await api.put(url()).set(owner.auth).set('content-type', 'application/pdf').send(pdf)).status, 404);
    assert.equal(storage.uploads.length, 0);
  });
});
