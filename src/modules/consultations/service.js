// Consultations (Phase 7): one Consultation per confirmed booking, the owner's Meet link through
// Google Calendar (ADR 0003, ADR 0011), consent, session start/end and transcript-segment intake.
// Provider calls never run inside a transaction: state is read, the call is made, then a guarded
// update records the outcome. Every maintenance step is idempotent and reconciles from booking state.
import { z } from 'zod';
import { conflict, forbidden, notFound } from '../../core/errors/app-error.js';
import { decrypt, encrypt } from '../../core/security/crypto.js';
import { AUDIT_EVENTS, recordAudit } from '../auth/index.js';
import { OUTBOX_EVENTS } from '../bookings/index.js';

const MINUTE_MS = 60 * 1000;
export const START_EARLY_MS = 10 * MINUTE_MS; // the astrologer may open the session 10 minutes early
export const SEGMENT_EARLY_MS = 5 * MINUTE_MS;
export const SEGMENT_LATE_MS = 15 * MINUTE_MS; // late flushes from clients after the slot end
const TOKEN_SKEW_MS = 60 * 1000;
const BATCH = 50;

/** Bookings whose Meet link is shown to the parties. */
const LIVE_BOOKING = new Set(['CONFIRMED', 'AWAITING_COMPLETION']);
/** Bookings whose calendar event must not exist. */
const GONE_BOOKING = ['EXPIRED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_ASTROLOGER', 'CANCELLED_BY_ADMIN'];

export const segmentsSchema = z.object({
  segments: z
    .array(
      z
        .object({
          sequence: z.number().int().min(0).max(1_000_000),
          startMs: z.number().int().min(0).max(24 * 60 * MINUTE_MS),
          endMs: z.number().int().min(0).max(24 * 60 * MINUTE_MS),
          text: z.string().trim().min(1).max(2000),
          language: z.string().trim().min(2).max(16).optional(),
        })
        .refine((s) => s.endMs >= s.startMs, { message: 'endMs must not be before startMs' }),
    )
    .min(1)
    .max(BATCH),
});

export const consentSchema = z.object({
  scope: z.enum(['TRANSCRIPTION', 'AI_PROCESSING']),
  allow: z.boolean(),
  textVersion: z.string().trim().min(1).max(40),
});

const credentialAad = (userId) => `google_credential:${userId}`;

export function createConsultationService({ prisma, config, calendar = null, now = Date.now, logger = null }) {
  const astrologerEmail = config.auth.astrologerEmails[0] ?? null;
  const key = config.auth.tokenEncryptionKey;

  // -------------------------------------------------------------------------------------------
  // Views and access

  async function load(id) {
    const consultation = await prisma.consultation.findUnique({ where: { id }, include: { booking: true } });
    if (!consultation) throw notFound('Consultation not found');
    return consultation;
  }

  /** Returns the party role, or null for an admin; 404 for anyone else (no existence leak). */
  function partyOf(principal, consultation) {
    if (principal.roles.includes('ASTROLOGER')) return 'ASTROLOGER';
    if (principal.roles.includes('CUSTOMER') && consultation.booking.customerId === principal.userId) return 'CUSTOMER';
    if (principal.roles.includes('ADMIN')) return null;
    throw notFound('Consultation not found');
  }

  function view(consultation, party) {
    const { booking } = consultation;
    const showLink = party !== null && LIVE_BOOKING.has(booking.status);
    return {
      id: consultation.id,
      bookingId: consultation.bookingId,
      status: consultation.status,
      bookingStatus: booking.status,
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      meetReady: Boolean(consultation.meetJoinUrl),
      // The join link goes only to the two parties, never to admin (BUSINESS-WORKFLOWS §8).
      meetJoinUrl: showLink ? consultation.meetJoinUrl : null,
      startedAt: consultation.startedAt?.toISOString() ?? null,
      endedAt: consultation.endedAt?.toISOString() ?? null,
      transcriptStatus: consultation.transcriptStatus,
    };
  }

  async function auditAdmin(principal, consultation, info) {
    await recordAudit(prisma, {
      event: AUDIT_EVENTS.ADMIN_CONSULTATION_ACCESS,
      userId: principal.userId,
      ...info,
      metadata: { consultationId: consultation.id },
    });
  }

  async function get(principal, id, info = {}) {
    const consultation = await load(id);
    const party = partyOf(principal, consultation);
    if (party === null) await auditAdmin(principal, consultation, info);
    return view(consultation, party);
  }

  async function list(principal, { limit = 50 } = {}) {
    const isAstrologer = principal.roles.includes('ASTROLOGER');
    const isAdmin = principal.roles.includes('ADMIN');
    const where = isAstrologer || isAdmin ? {} : { booking: { customerId: principal.userId } };
    const rows = await prisma.consultation.findMany({
      where,
      include: { booking: true },
      orderBy: { booking: { startsAt: 'desc' } },
      take: limit,
    });
    const party = isAstrologer ? 'ASTROLOGER' : isAdmin ? null : 'CUSTOMER';
    return rows.map((row) => view(row, party ?? (row.booking.customerId === principal.userId ? 'CUSTOMER' : null)));
  }

  // -------------------------------------------------------------------------------------------
  // Session lifecycle (astrologer only)

  async function start(principal, id) {
    if (!principal.roles.includes('ASTROLOGER')) throw forbidden();
    const consultation = await load(id);
    const at = new Date(now());
    const { booking } = consultation;
    if (!LIVE_BOOKING.has(booking.status)) throw conflict('BOOKING_NOT_ACTIVE', 'The booking is not active');
    if (at.getTime() < booking.startsAt.getTime() - START_EARLY_MS || at >= booking.endsAt) {
      throw conflict('OUTSIDE_SESSION_WINDOW', 'The session can only start around its slot');
    }
    const { count } = await prisma.consultation.updateMany({
      where: { id, status: 'SCHEDULED' },
      data: { status: 'IN_PROGRESS', startedAt: at },
    });
    if (count !== 1 && consultation.status !== 'IN_PROGRESS') {
      throw conflict('CONSULTATION_STATE', 'The consultation has already ended');
    }
    return view(await load(id), 'ASTROLOGER');
  }

  async function end(principal, id) {
    if (!principal.roles.includes('ASTROLOGER')) throw forbidden();
    const consultation = await load(id);
    const { count } = await prisma.consultation.updateMany({
      where: { id, status: 'IN_PROGRESS' },
      data: { status: 'ENDED', endedAt: new Date(now()) },
    });
    if (count !== 1 && consultation.status !== 'ENDED') {
      throw conflict('CONSULTATION_STATE', 'The consultation has not started');
    }
    return view(await load(id), 'ASTROLOGER');
  }

  // -------------------------------------------------------------------------------------------
  // Consent (customer)

  function consentView(record) {
    return {
      scope: record.scope,
      textVersion: record.textVersion,
      givenAt: record.givenAt.toISOString(),
      withdrawnAt: record.withdrawnAt?.toISOString() ?? null,
      effective: record.withdrawnAt === null,
    };
  }

  async function getConsent(principal, id) {
    const consultation = await load(id);
    const party = partyOf(principal, consultation);
    if (party === null) throw notFound('Consultation not found');
    const records = await prisma.consentRecord.findMany({
      where: { bookingId: consultation.bookingId, userId: consultation.booking.customerId },
      orderBy: { scope: 'asc' },
    });
    return records.map(consentView);
  }

  async function setConsent(principal, id, { scope, allow, textVersion }, info = {}) {
    const consultation = await load(id);
    if (partyOf(principal, consultation) !== 'CUSTOMER') throw forbidden();
    const at = new Date(now());
    const where = {
      bookingId_userId_scope: { bookingId: consultation.bookingId, userId: principal.userId, scope },
    };
    if (allow) {
      const record = await prisma.consentRecord.upsert({
        where,
        create: {
          bookingId: consultation.bookingId,
          userId: principal.userId,
          scope,
          textVersion,
          givenAt: at,
          ip: info.ip ?? null,
          userAgent: info.userAgent ?? null,
        },
        update: { textVersion, givenAt: at, withdrawnAt: null, ip: info.ip ?? null, userAgent: info.userAgent ?? null },
      });
      return consentView(record);
    }
    // Withdrawal is allowed until the session starts (BUSINESS-WORKFLOWS §8).
    if (at >= consultation.booking.startsAt) {
      throw conflict('CONSENT_LOCKED', 'Consent can no longer be withdrawn after the session start');
    }
    const existing = await prisma.consentRecord.findUnique({ where });
    if (!existing) throw notFound('No consent to withdraw');
    const record = existing.withdrawnAt
      ? existing
      : await prisma.consentRecord.update({ where, data: { withdrawnAt: at } });
    return consentView(record);
  }

  // -------------------------------------------------------------------------------------------
  // Transcript segments (clients send what the browser transcribed; merging is Phase 8)

  async function addSegments(principal, id, { segments }) {
    const consultation = await load(id);
    const party = partyOf(principal, consultation);
    if (party === null) throw forbidden();
    const { booking } = consultation;
    const at = now();
    if (!LIVE_BOOKING.has(booking.status)) throw conflict('BOOKING_NOT_ACTIVE', 'The booking is not active');
    if (at < booking.startsAt.getTime() - SEGMENT_EARLY_MS || at > booking.endsAt.getTime() + SEGMENT_LATE_MS) {
      throw conflict('OUTSIDE_SESSION_WINDOW', 'Transcript segments are accepted only during the session');
    }
    if (!['NONE', 'COLLECTING'].includes(consultation.transcriptStatus)) {
      throw conflict('TRANSCRIPT_CLOSED', 'The transcript is no longer collecting');
    }
    const consent = await prisma.consentRecord.findUnique({
      where: {
        bookingId_userId_scope: { bookingId: booking.id, userId: booking.customerId, scope: 'TRANSCRIPTION' },
      },
    });
    if (!consent || consent.withdrawnAt) throw conflict('CONSENT_REQUIRED', 'The customer has not consented to transcription');

    const { count } = await prisma.$transaction(async (tx) => {
      const created = await tx.transcriptSegment.createMany({
        data: segments.map((s) => ({ consultationId: id, speakerRole: party, ...s })),
        skipDuplicates: true, // a retried batch is harmless: (consultation, speaker, sequence) is unique
      });
      await tx.consultation.updateMany({
        where: { id, transcriptStatus: 'NONE' },
        data: { transcriptStatus: 'COLLECTING' },
      });
      return created;
    });
    return { received: segments.length, accepted: count };
  }

  // -------------------------------------------------------------------------------------------
  // Maintenance: outbox consumption and Meet reconciliation

  /** booking.confirmed → exactly one Consultation per booking. */
  async function processConfirmed() {
    const rows = await prisma.outboxEvent.findMany({
      where: { eventType: OUTBOX_EVENTS.CONFIRMED, status: 'PENDING', availableAt: { lte: new Date(now()) } },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    let created = 0;
    for (const row of rows) {
      await prisma.$transaction(async (tx) => {
        const existing = await tx.consultation.findUnique({ where: { bookingId: row.aggregateId } });
        if (!existing) {
          const booking = await tx.booking.findUnique({ where: { id: row.aggregateId }, select: { id: true } });
          if (booking) {
            await tx.consultation.createMany({ data: [{ bookingId: booking.id }], skipDuplicates: true });
            created += 1;
          }
        }
        await tx.outboxEvent.updateMany({
          where: { id: row.id, status: 'PENDING' },
          data: { status: 'DISPATCHED', dispatchedAt: new Date(now()), attempts: { increment: 1 } },
        });
      });
    }
    return created;
  }

  async function accessToken() {
    if (!astrologerEmail) return null;
    const owner = await prisma.user.findUnique({ where: { email: astrologerEmail }, include: { googleCredential: true } });
    const credential = owner?.googleCredential;
    if (!credential) return null;
    const aad = credentialAad(owner.id);
    if (credential.accessTokenEncrypted && credential.accessTokenExpiresAt?.getTime() > now() + TOKEN_SKEW_MS) {
      return decrypt(key, credential.accessTokenEncrypted, aad);
    }
    const refreshed = await calendar.refreshAccessToken(decrypt(key, credential.refreshTokenEncrypted, aad));
    await prisma.googleCredential.update({
      where: { userId: owner.id },
      data: {
        accessTokenEncrypted: encrypt(key, refreshed.accessToken, aad),
        accessTokenExpiresAt: new Date(now() + refreshed.expiresInSeconds * 1000),
      },
    });
    return refreshed.accessToken;
  }

  async function createMeetings(token, result) {
    const pending = await prisma.consultation.findMany({
      where: {
        calendarEventId: null,
        status: 'SCHEDULED',
        booking: { status: 'CONFIRMED', endsAt: { gt: new Date(now()) } },
      },
      include: { booking: { include: { customer: { select: { email: true } } } } },
      take: BATCH,
    });
    for (const c of pending) {
      let event;
      try {
        event = await calendar.insertEvent(token, {
          consultationId: c.id,
          startsAt: c.booking.startsAt,
          endsAt: c.booking.endsAt,
          summary: 'ASTRA consultation',
          attendees: [c.booking.customer.email],
        });
      } catch (err) {
        if (err?.name !== 'GoogleConflictError') throw err;
        event = await calendar.getEvent(token, eventIdForLookup(c.id));
      }
      if (!event?.eventId) continue;
      const { count } = await prisma.consultation.updateMany({
        where: { id: c.id, calendarEventId: null },
        data: { calendarEventId: event.eventId, meetJoinUrl: event.joinUrl, meetCreatedAt: new Date(now()) },
      });
      result.meetCreated += count;
    }
  }

  /** booking.rescheduled → move the event to the booking's current times. */
  async function patchMeetings(token, result) {
    const rows = await prisma.outboxEvent.findMany({
      where: { eventType: OUTBOX_EVENTS.RESCHEDULED, status: 'PENDING', availableAt: { lte: new Date(now()) } },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
    });
    for (const row of rows) {
      const c = await prisma.consultation.findUnique({ where: { bookingId: row.aggregateId }, include: { booking: true } });
      if (c?.calendarEventId && LIVE_BOOKING.has(c.booking.status)) {
        await calendar.patchEvent(token, c.calendarEventId, { startsAt: c.booking.startsAt, endsAt: c.booking.endsAt });
        result.meetPatched += 1;
      }
      await prisma.outboxEvent.updateMany({
        where: { id: row.id, status: 'PENDING' },
        data: { status: 'DISPATCHED', dispatchedAt: new Date(now()), attempts: { increment: 1 } },
      });
    }
  }

  /** Cancelled or expired bookings lose their event; reconciled from booking state, not the outbox. */
  async function deleteMeetings(token, result) {
    const gone = await prisma.consultation.findMany({
      where: { calendarEventId: { not: null }, booking: { status: { in: GONE_BOOKING } } },
      take: BATCH,
    });
    for (const c of gone) {
      await calendar.deleteEvent(token, c.calendarEventId);
      const { count } = await prisma.consultation.updateMany({
        where: { id: c.id, calendarEventId: c.calendarEventId },
        data: { calendarEventId: null, meetJoinUrl: null },
      });
      result.meetDeleted += count;
    }
  }

  async function syncMeetings() {
    const result = { meetCreated: 0, meetPatched: 0, meetDeleted: 0, meetStatus: 'OK' };
    if (!calendar) return { ...result, meetStatus: 'NOT_CONFIGURED' };
    try {
      const token = await accessToken();
      if (!token) return { ...result, meetStatus: 'NOT_CONNECTED' };
      await deleteMeetings(token, result);
      await patchMeetings(token, result);
      await createMeetings(token, result);
    } catch (err) {
      // Normalised provider errors only; tokens and provider bodies are never logged.
      result.meetStatus = err?.name === 'GoogleRejectedError' ? 'REJECTED' : 'UNAVAILABLE';
      logger?.warn({ reason: err?.reason ?? err?.name }, 'meet sync stopped');
    }
    return result;
  }

  async function runMaintenance() {
    const consultationsCreated = await processConfirmed();
    return { consultationsCreated, ...(await syncMeetings()) };
  }

  return { get, list, start, end, getConsent, setConsent, addSegments, processConfirmed, syncMeetings, runMaintenance };
}

// Kept local so the module does not import the adapter: the event id rule is part of ADR 0011.
function eventIdForLookup(consultationId) {
  return `astra${String(consultationId).replaceAll('-', '').toLowerCase()}`;
}
