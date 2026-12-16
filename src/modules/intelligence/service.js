// Phase 8: transcript merge, AI summarisation and consultation intelligence (ADR 0012,
// BUSINESS-WORKFLOWS §9–10). Runs from the maintenance endpoint, one job at a time. The AI call is
// never inside a transaction; success stores the summary and deletes the transcript atomically.
import { z } from 'zod';
import { conflict, notFound } from '../../core/errors/app-error.js';
import { AUDIT_EVENTS, recordAudit } from '../auth/index.js';
import { SEGMENT_LATE_MS } from '../consultations/index.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
export const PROMPT_VERSION = 'summary-v1';
export const PROCESSING_VERSION = 'p8.1';
export const MAX_ATTEMPTS = 3;
export const TRANSCRIPT_HOLD_MS = 7 * 24 * HOUR; // C-4: never kept longer than 7 days
export const RETRY_BACKOFF_MS = 15 * MINUTE;
export const QUOTA_BACKOFF_MS = 6 * HOUR;
export const STUCK_MS = 15 * MINUTE;
const BATCH = 5;
const OPEN_JOB = ['QUEUED', 'WAITING_QUOTA', 'PROCESSING'];

const PLACEHOLDER = /^(n\/?a|none|null|todo|tbd|lorem ipsum.*|placeholder|\.\.\.|-)$/i;
const realText = (min) => z.string().trim().min(min).max(4000).refine((s) => !PLACEHOLDER.test(s), 'placeholder');
export const aiOutputSchema = z.object({
  summary: realText(20),
  keyPoints: z.array(realText(3)).max(20),
  recommendations: z.array(realText(3)).max(20),
  followUps: z.array(realText(3)).max(20),
});
const CATEGORIES = { keyPoints: 'KEY_POINT', recommendations: 'RECOMMENDATION', followUps: 'FOLLOW_UP' };

/** Removes contact details and known names before text leaves the system. */
export function redact(text, names = []) {
  let out = text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[EMAIL]')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '[LINK]')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, '[PHONE]');
  for (const name of names) {
    for (const part of String(name ?? '').split(/\s+/).filter((p) => p.length >= 3)) {
      out = out.replace(new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), '[NAME]');
    }
  }
  return out;
}

/** Orders segments by startMs, then speaker, then sequence, and labels each line. */
export function mergeSegments(segments) {
  return [...segments]
    .sort((a, b) => a.startMs - b.startMs || a.speakerRole.localeCompare(b.speakerRole) || a.sequence - b.sequence)
    .map((s) => `${s.speakerRole === 'ASTROLOGER' ? 'Astrologer' : 'Customer'}: ${s.text}`)
    .join('\n');
}

function buildPrompt(transcript) {
  return [
    'You summarise an astrology consultation for the customer and the astrologer.',
    'Reply with JSON only: {"summary": string, "keyPoints": string[], "recommendations": string[], "followUps": string[]}.',
    'Use only what the transcript says. Do not invent facts. Use empty arrays when nothing applies.',
    'Transcript:',
    transcript,
  ].join('\n');
}

export function createIntelligenceService({ prisma, ai = null, now = Date.now, logger = null }) {
  const deleteTranscript = (at) => ({ transcriptStatus: 'DELETED', mergedTranscript: null, transcriptDeletedAt: at });

  async function hasConsent(db, booking, scope) {
    const row = await db.consentRecord.findUnique({
      where: { bookingId_userId_scope: { bookingId: booking.id, userId: booking.customerId, scope } },
    });
    return Boolean(row && !row.withdrawnAt);
  }

  // -------------------------------------------------------------------------------------------
  // Merge (after slot end + grace)

  async function mergeDue() {
    const at = new Date(now());
    const due = await prisma.consultation.findMany({
      where: {
        transcriptStatus: { in: ['NONE', 'COLLECTING'] },
        booking: { endsAt: { lt: new Date(at.getTime() - SEGMENT_LATE_MS) } },
      },
      include: { booking: true },
      take: 50,
    });
    let merged = 0;
    for (const c of due) {
      const segments = await prisma.transcriptSegment.findMany({ where: { consultationId: c.id } });
      const transcribe = segments.length > 0 && (await hasConsent(prisma, c.booking, 'TRANSCRIPTION'));
      const allowAi = transcribe && (await hasConsent(prisma, c.booking, 'AI_PROCESSING'));
      await prisma.$transaction(async (tx) => {
        const guard = { id: c.id, transcriptStatus: { in: ['NONE', 'COLLECTING'] } };
        if (!transcribe) {
          const { count } = await tx.consultation.updateMany({ where: guard, data: { transcriptStatus: 'NO_TRANSCRIPT' } });
          if (count) await tx.transcriptSegment.deleteMany({ where: { consultationId: c.id } });
          return;
        }
        const data = allowAi
          ? { transcriptStatus: 'MERGED', mergedTranscript: mergeSegments(segments), transcriptExpiresAt: new Date(at.getTime() + TRANSCRIPT_HOLD_MS) }
          : deleteTranscript(at);
        const { count } = await tx.consultation.updateMany({ where: guard, data });
        if (!count) return; // another run merged it
        await tx.transcriptSegment.deleteMany({ where: { consultationId: c.id } });
        await tx.aIProcessingJob.create({
          data: {
            consultationId: c.id,
            status: allowAi ? 'QUEUED' : 'SKIPPED_NO_CONSENT',
            ...versions(),
            finishedAt: allowAi ? null : at,
          },
        });
        merged += 1;
      });
    }
    return merged;
  }

  function versions() {
    return {
      provider: ai?.provider ?? 'gemini',
      model: ai?.model ?? 'unconfigured',
      promptVersion: PROMPT_VERSION,
      processingVersion: PROCESSING_VERSION,
    };
  }

  // -------------------------------------------------------------------------------------------
  // AI jobs

  async function recoverStuck() {
    const { count } = await prisma.aIProcessingJob.updateMany({
      where: { status: 'PROCESSING', startedAt: { lt: new Date(now() - STUCK_MS) } },
      data: { status: 'QUEUED', nextAttemptAt: null },
    });
    return count;
  }

  async function finish(jobId, data) {
    await prisma.aIProcessingJob.updateMany({ where: { id: jobId, status: 'PROCESSING' }, data });
  }

  async function processJob(job) {
    const at = new Date(now());
    const claimed = await prisma.aIProcessingJob.updateMany({
      where: { id: job.id, status: { in: ['QUEUED', 'WAITING_QUOTA'] } },
      data: { status: 'PROCESSING', attempts: { increment: 1 }, startedAt: at, ...versions() },
    });
    if (!claimed.count) return 'SKIPPED';
    const attempts = job.attempts + 1;
    const c = await prisma.consultation.findUnique({
      where: { id: job.consultationId },
      include: { booking: { include: { customer: true } } },
    });
    if (!c?.mergedTranscript || c.transcriptStatus !== 'MERGED') {
      await finish(job.id, { status: 'FAILED', failureReason: 'TRANSCRIPT_MISSING', finishedAt: at });
      return 'FAILED';
    }
    if (!(await hasConsent(prisma, c.booking, 'AI_PROCESSING'))) {
      await prisma.$transaction([
        prisma.aIProcessingJob.updateMany({
          where: { id: job.id, status: 'PROCESSING' },
          data: { status: 'SKIPPED_NO_CONSENT', finishedAt: at },
        }),
        prisma.consultation.update({ where: { id: c.id }, data: deleteTranscript(at) }),
      ]);
      return 'SKIPPED_NO_CONSENT';
    }

    let result;
    let output;
    try {
      const names = [c.booking.customer?.displayName];
      result = await ai.generateJson(buildPrompt(redact(c.mergedTranscript, names)));
      output = aiOutputSchema.parse(JSON.parse(result.text));
    } catch (err) {
      const usage = { inputTokens: result?.inputTokens ?? null, outputTokens: result?.outputTokens ?? null };
      if (err?.name === 'GeminiQuotaError') {
        // A quota wait does not use up an attempt.
        await finish(job.id, { status: 'WAITING_QUOTA', attempts: job.attempts, nextAttemptAt: new Date(at.getTime() + QUOTA_BACKOFF_MS), failureReason: 'QUOTA' });
        return 'WAITING_QUOTA';
      }
      const reason = err?.name === 'GeminiRejectedError' ? 'PROVIDER_REJECTED'
        : err?.name === 'GeminiUnavailableError' ? 'PROVIDER_UNAVAILABLE' : 'INVALID_OUTPUT';
      const final = reason === 'PROVIDER_REJECTED' || attempts >= MAX_ATTEMPTS;
      await finish(job.id, final
        ? { status: 'FAILED', failureReason: reason, finishedAt: at, ...usage }
        : { status: 'QUEUED', failureReason: reason, nextAttemptAt: new Date(at.getTime() + RETRY_BACKOFF_MS * attempts), ...usage });
      logger?.warn?.({ jobId: job.id, reason, attempts }, 'ai job attempt failed');
      return final ? 'FAILED' : 'RETRY';
    }

    const provenance = { consultationId: c.id, aiJobId: job.id, processingVersion: PROCESSING_VERSION };
    const customerId = c.booking.customerId;
    const done = await prisma.$transaction(async (tx) => {
      const { count } = await tx.aIProcessingJob.updateMany({
        where: { id: job.id, status: 'PROCESSING' },
        data: { status: 'SUCCEEDED', finishedAt: at, failureReason: null, nextAttemptAt: null, inputTokens: result.inputTokens, outputTokens: result.outputTokens },
      });
      if (!count) return false; // recovered and re-claimed elsewhere: let that run win
      await tx.consultationSummary.create({ data: { ...provenance, customerId, summaryText: output.summary } });
      const insights = Object.entries(CATEGORIES).flatMap(([key, category]) =>
        output[key].map((content) => ({ ...provenance, customerId, source: 'AI_GENERATED', category, content })));
      if (insights.length) await tx.consultationInsight.createMany({ data: insights });
      await tx.consultation.update({ where: { id: c.id }, data: deleteTranscript(at) });
      return true;
    });
    return done ? 'SUCCEEDED' : 'SKIPPED';
  }

  async function processJobs() {
    if (!ai) return { aiStatus: 'NOT_CONFIGURED' };
    const recovered = await recoverStuck();
    const jobs = await prisma.aIProcessingJob.findMany({
      where: {
        status: { in: ['QUEUED', 'WAITING_QUOTA'] },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date(now()) } }],
      },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    const outcomes = {};
    for (const job of jobs) { // concurrency 1
      const outcome = await processJob(job);
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      if (outcome === 'WAITING_QUOTA') break; // no point hammering an exhausted quota
    }
    return { recovered, ...outcomes };
  }

  /** C-4: a transcript older than 7 days is deleted and its open jobs fail. */
  async function expireTranscripts() {
    const at = new Date(now());
    const rows = await prisma.consultation.findMany({
      where: { transcriptStatus: 'MERGED', transcriptExpiresAt: { lt: at } },
      select: { id: true },
    });
    for (const { id } of rows) {
      await prisma.$transaction([
        prisma.consultation.updateMany({ where: { id, transcriptStatus: 'MERGED' }, data: deleteTranscript(at) }),
        prisma.aIProcessingJob.updateMany({
          where: { consultationId: id, status: { in: OPEN_JOB } },
          data: { status: 'FAILED', failureReason: 'TRANSCRIPT_EXPIRED', finishedAt: at },
        }),
      ]);
    }
    return rows.length;
  }

  async function runMaintenance() {
    const transcriptsMerged = await mergeDue();
    const transcriptsExpired = await expireTranscripts();
    const ai = await processJobs();
    return { transcriptsMerged, transcriptsExpired, ai };
  }

  // -------------------------------------------------------------------------------------------
  // Reads and customer controls

  async function loadForParty(principal, id) {
    const c = await prisma.consultation.findUnique({ where: { id }, include: { booking: true } });
    if (!c) throw notFound('Consultation not found');
    if (principal.roles.includes('ASTROLOGER')) return { c, admin: false };
    if (principal.roles.includes('CUSTOMER') && c.booking.customerId === principal.userId) return { c, admin: false };
    if (principal.roles.includes('ADMIN')) return { c, admin: true };
    throw notFound('Consultation not found');
  }

  const insightView = (i) => ({
    id: i.id, category: i.category, content: i.content, source: i.source,
    consultationId: i.consultationId, aiJobId: i.aiJobId, processingVersion: i.processingVersion,
    createdAt: i.createdAt.toISOString(),
  });
  const summaryView = (s) => ({
    id: s.id, consultationId: s.consultationId, summaryText: s.summaryText, source: 'AI_GENERATED',
    aiJobId: s.aiJobId, processingVersion: s.processingVersion, createdAt: s.createdAt.toISOString(),
  });

  async function getIntelligence(principal, id, info = {}) {
    const { c, admin } = await loadForParty(principal, id);
    if (admin) {
      await recordAudit(prisma, { event: AUDIT_EVENTS.ADMIN_CONSULTATION_ACCESS, userId: principal.userId, ...info, metadata: { consultationId: id, view: 'intelligence' } });
    }
    const visible = { consultationId: id, customerDeletedAt: null };
    const [summary, insights, job] = await Promise.all([
      prisma.consultationSummary.findFirst({ where: visible, orderBy: { createdAt: 'desc' } }),
      prisma.consultationInsight.findMany({ where: visible, orderBy: { createdAt: 'asc' } }),
      prisma.aIProcessingJob.findFirst({ where: { consultationId: id }, orderBy: { createdAt: 'desc' } }),
    ]);
    return {
      consultationId: id,
      transcriptStatus: c.transcriptStatus,
      processing: job ? { status: job.status, failureReason: job.failureReason, attempts: job.attempts, model: job.model, processingVersion: job.processingVersion } : null,
      summary: summary ? summaryView(summary) : null,
      insights: insights.map(insightView),
    };
  }

  /** Customer timeline / cross-consultation context. Always scoped to one customer. */
  async function history(customerId, { limit = 50 } = {}) {
    const where = { customerId, customerDeletedAt: null };
    const [summaries, insights] = await Promise.all([
      prisma.consultationSummary.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit, include: { consultation: { include: { booking: true } } } }),
      prisma.consultationInsight.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit * 10 }),
    ]);
    return {
      customerId,
      timeline: summaries.map((s) => ({
        ...summaryView(s),
        startsAt: s.consultation.booking.startsAt.toISOString(),
        insights: insights.filter((i) => i.consultationId === s.consultationId).map(insightView),
      })),
      otherInsights: insights.filter((i) => !summaries.some((s) => s.consultationId === i.consultationId)).map(insightView),
    };
  }

  async function customerHistory(principal) {
    return history(principal.userId);
  }

  async function staffHistory(principal, customerId, info = {}) {
    const user = await prisma.user.findUnique({ where: { id: customerId }, select: { id: true } });
    if (!user) throw notFound('Customer not found');
    if (!principal.roles.includes('ASTROLOGER')) {
      await recordAudit(prisma, { event: AUDIT_EVENTS.ADMIN_CONSULTATION_ACCESS, userId: principal.userId, ...info, metadata: { customerId, view: 'history' } });
    }
    return history(customerId);
  }

  async function deleteSummary(principal, id) {
    const c = await prisma.consultation.findUnique({ where: { id }, include: { booking: true } });
    if (!c || c.booking.customerId !== principal.userId) throw notFound('Consultation not found');
    const at = new Date(now());
    const where = { consultationId: id, customerId: principal.userId, customerDeletedAt: null };
    const [s, i] = await prisma.$transaction([
      prisma.consultationSummary.updateMany({ where, data: { customerDeletedAt: at } }),
      prisma.consultationInsight.updateMany({ where: { ...where, source: 'AI_GENERATED' }, data: { customerDeletedAt: at } }),
    ]);
    return { summariesDeleted: s.count, insightsDeleted: i.count };
  }

  /** Admin reprocessing while the transcript still exists. */
  async function retry(principal, id, info = {}) {
    const c = await prisma.consultation.findUnique({ where: { id } });
    if (!c) throw notFound('Consultation not found');
    if (c.transcriptStatus !== 'MERGED' || !c.mergedTranscript) {
      throw conflict('TRANSCRIPT_UNAVAILABLE', 'The transcript no longer exists, so it cannot be reprocessed');
    }
    const job = await prisma.$transaction(async (tx) => {
      const open = await tx.aIProcessingJob.findFirst({ where: { consultationId: id, status: { in: OPEN_JOB } } });
      if (open) throw conflict('AI_JOB_ACTIVE', 'A processing job is already queued or running');
      return tx.aIProcessingJob.create({ data: { consultationId: id, status: 'QUEUED', ...versions() } });
    });
    await recordAudit(prisma, { event: AUDIT_EVENTS.ADMIN_CONSULTATION_ACCESS, userId: principal.userId, ...info, metadata: { consultationId: id, action: 'ai_retry', aiJobId: job.id } });
    return { aiJobId: job.id, status: job.status };
  }

  return { mergeDue, processJobs, expireTranscripts, runMaintenance, getIntelligence, customerHistory, staffHistory, deleteSummary, retry };
}
