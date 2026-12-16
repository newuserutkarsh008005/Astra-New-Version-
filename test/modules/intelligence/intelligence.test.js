// Phase 8: transcript merge, AI job pipeline, provenance and customer history (real PostgreSQL, fake AI).
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../../src/app.js';
import { createLimiters } from '../../../src/routes/index.js';
import { createIntelligenceService, redact, mergeSegments, QUOTA_BACKOFF_MS } from '../../../src/modules/intelligence/index.js';
import { GeminiQuotaError } from '../../../src/integrations/gemini/client.js';
import { needsDb, testConfig, silentLogger, okDb } from '../../helpers.js';
import { openPrisma, resetDb, createConfig, createUser, bookingData, BASE, HOUR, DAY } from '../../database/fixtures.js';
import { signIn } from '../sign-in.js';

const GOOD = JSON.stringify({
  summary: 'The customer asked about career timing and the astrologer discussed upcoming transits.',
  keyPoints: ['Career change considered'],
  recommendations: ['Wait until spring'],
  followUps: [],
});

function fakeAi(responses) {
  const calls = [];
  return {
    provider: 'gemini', model: 'fake-model', calls,
    async generateJson(prompt) {
      calls.push(prompt);
      const r = responses.shift() ?? GOOD;
      if (r instanceof Error) throw r;
      return { text: r, inputTokens: 100, outputTokens: 50 };
    },
  };
}

describe('intelligence', needsDb, () => {
  const prisma = openPrisma();
  const config = testConfig();
  let clock;
  let customer;
  before(async () => prisma.$connect());
  after(async () => prisma?.$disconnect());
  beforeEach(async () => {
    await resetDb(prisma);
    await createConfig(prisma);
    customer = await createUser(prisma, { displayName: 'Ravi Kumar' });
    clock = BASE.getTime() + 2 * HOUR; // after slot end + grace
  });

  let slot = 0;
  async function session(user = customer, { scopes = ['TRANSCRIPTION', 'AI_PROCESSING'], segments = true } = {}) {
    const booking = await prisma.booking.create({ data: bookingData(user.id, new Date(BASE.getTime() - slot++ * HOUR), { status: 'CONFIRMED' }) });
    const c = await prisma.consultation.create({ data: { bookingId: booking.id, transcriptStatus: 'COLLECTING' } });
    for (const scope of scopes) {
      await prisma.consentRecord.create({ data: { userId: user.id, bookingId: booking.id, scope, textVersion: 'v1' } });
    }
    if (segments) {
      await prisma.transcriptSegment.createMany({
        data: [
          { consultationId: c.id, speakerRole: 'CUSTOMER', sequence: 0, startMs: 1000, endMs: 2000, text: 'I am Ravi, mail me at ravi@x.com' },
          { consultationId: c.id, speakerRole: 'ASTROLOGER', sequence: 0, startMs: 0, endMs: 900, text: 'Welcome' },
        ],
      });
    }
    return { booking, c };
  }

  it('redacts contact details and names, and merges segments in time order', () => {
    const out = redact('Ravi Kumar: call +91 98765 43210 or a@b.co, see https://x.io', ['Ravi Kumar']);
    assert.equal(out, '[NAME] [NAME]: call [PHONE] or [EMAIL], see [LINK]');
    const merged = mergeSegments([
      { speakerRole: 'CUSTOMER', sequence: 0, startMs: 5, text: 'b' },
      { speakerRole: 'ASTROLOGER', sequence: 0, startMs: 5, text: 'a' },
      { speakerRole: 'CUSTOMER', sequence: 1, startMs: 1, text: 'first' },
    ]);
    assert.equal(merged, 'Customer: first\nAstrologer: a\nCustomer: b');
  });

  it('succeeds: stores summary and insights with provenance, then deletes the transcript', async () => {
    const ai = fakeAi([]);
    const svc = createIntelligenceService({ prisma, ai, now: () => clock });
    const { c } = await session();
    const r = await svc.runMaintenance();
    assert.equal(r.transcriptsMerged, 1);
    assert.equal(r.ai.SUCCEEDED, 1);
    assert.ok(!ai.calls[0].includes('ravi@x.com') && !ai.calls[0].includes('Ravi'));
    const after = await prisma.consultation.findUnique({ where: { id: c.id } });
    assert.equal(after.transcriptStatus, 'DELETED');
    assert.equal(after.mergedTranscript, null);
    assert.equal(await prisma.transcriptSegment.count(), 0);
    const job = await prisma.aIProcessingJob.findFirst();
    assert.deepEqual([job.status, job.model, job.promptVersion, job.processingVersion], ['SUCCEEDED', 'fake-model', 'summary-v1', 'p8.1']);
    const insights = await prisma.consultationInsight.findMany();
    assert.equal(insights.length, 2);
    assert.ok(insights.every((i) => i.aiJobId === job.id && i.source === 'AI_GENERATED' && i.processingVersion === 'p8.1'));
    assert.equal((await svc.runMaintenance()).ai.SUCCEEDED, undefined); // idempotent
  });

  it('retries invalid output then fails without storing anything; consultation untouched', async () => {
    const svc = createIntelligenceService({ prisma, ai: fakeAi(['not json', '{"summary":"N/A","keyPoints":[],"recommendations":[],"followUps":[]}', 'x']), now: () => clock });
    const { c } = await session();
    await svc.runMaintenance();
    for (let i = 0; i < 2; i += 1) { clock += DAY; await svc.processJobs(); }
    const job = await prisma.aIProcessingJob.findFirst();
    assert.deepEqual([job.status, job.attempts, job.failureReason], ['FAILED', 3, 'INVALID_OUTPUT']);
    assert.equal(await prisma.consultationSummary.count(), 0);
    const after = await prisma.consultation.findUnique({ where: { id: c.id }, include: { booking: true } });
    assert.equal(after.transcriptStatus, 'MERGED');
    assert.equal(after.booking.status, 'CONFIRMED');
    // admin reprocessing while the transcript exists
    const admin = await createUser(prisma);
    const retried = await createIntelligenceService({ prisma, ai: fakeAi([]), now: () => clock }).retry({ userId: admin.id, roles: ['ADMIN'] }, c.id);
    assert.equal(retried.status, 'QUEUED');
    // the 7-day hold then expires the transcript and fails the open job
    clock += 8 * DAY;
    await svc.expireTranscripts();
    const reopened = await prisma.aIProcessingJob.findUnique({ where: { id: retried.aiJobId } });
    assert.equal(reopened.failureReason, 'TRANSCRIPT_EXPIRED');
    assert.equal((await prisma.consultation.findUnique({ where: { id: c.id } })).mergedTranscript, null);
  });

  it('waits on quota without using an attempt', async () => {
    const svc = createIntelligenceService({ prisma, ai: fakeAi([new GeminiQuotaError('quota')]), now: () => clock });
    await session();
    await svc.runMaintenance();
    const job = await prisma.aIProcessingJob.findFirst();
    assert.deepEqual([job.status, job.attempts], ['WAITING_QUOTA', 0]);
    assert.equal(job.nextAttemptAt.getTime(), clock + QUOTA_BACKOFF_MS);
  });

  it('skips without AI consent and marks empty sessions NO_TRANSCRIPT', async () => {
    const ai = fakeAi([]);
    const svc = createIntelligenceService({ prisma, ai, now: () => clock });
    const { c: noAi } = await session(customer, { scopes: ['TRANSCRIPTION'] });
    const { c: empty } = await session(await createUser(prisma), { segments: false });
    await svc.runMaintenance();
    assert.equal(ai.calls.length, 0);
    assert.equal((await prisma.aIProcessingJob.findFirst()).status, 'SKIPPED_NO_CONSENT');
    assert.equal((await prisma.consultation.findUnique({ where: { id: noAi.id } })).transcriptStatus, 'DELETED');
    assert.equal((await prisma.consultation.findUnique({ where: { id: empty.id } })).transcriptStatus, 'NO_TRANSCRIPT');
  });

  it('isolates customer history over HTTP and lets customers delete summaries', async () => {
    const app = request(createApp({ config, logger: silentLogger(), db: okDb, prisma, google: null, limiters: createLimiters(), now: Date.now, razorpay: null, calendar: null }));
    const a = await signIn(prisma, config);
    const b = await signIn(prisma, config);
    const svc = createIntelligenceService({ prisma, ai: fakeAi([]), now: () => clock });
    const { c } = await session(a.user);
    await session(b.user);
    await svc.runMaintenance();
    await svc.processJobs();
    const mine = await app.get('/api/v1/me/consultation-history').set(a.auth);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.data.timeline.length, 1);
    assert.equal(mine.body.data.timeline[0].consultationId, c.id);
    assert.equal((await app.get(`/api/v1/consultations/${c.id}/intelligence`).set(b.auth)).status, 404);
    assert.equal((await app.get(`/api/v1/customers/${b.user.id}/consultation-history`).set(a.auth)).status, 403);
    assert.equal((await app.delete(`/api/v1/consultations/${c.id}/summary`).set(a.auth)).status, 200);
    const after = await app.get(`/api/v1/consultations/${c.id}/intelligence`).set(a.auth);
    assert.equal(after.body.data.summary, null);
    assert.equal(after.body.data.insights.length, 0);
  });
});
