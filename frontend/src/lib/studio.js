// Pure helpers for the astrologer studio (docs/api/API.md §7, §8, §8a, §8b). No React, no API client.
const MIN = 60_000;
export const START_EARLY_MS = 10 * MIN; // server: start allowed from 10 min before the slot
export const CAPTURE_BEFORE_MS = 5 * MIN; // segments accepted from 5 min before startsAt…
export const CAPTURE_AFTER_MS = 15 * MIN; // …to 15 min after endsAt
export const SEGMENT_MAX = 2000;
export const SEGMENT_BATCH = 50;
export const SEQUENCE_MAX = 1_000_000;
export const REPORT_MAX = 20_000;

const ms = (iso) => (iso ? Date.parse(iso) : NaN);

/** Joins astrologer bookings with consultations (matched on bookingId) and splits by time. */
export function groupSessions(bookings, consultations, now = Date.now()) {
  const byBooking = new Map((Array.isArray(consultations) ? consultations : []).map((c) => [c.bookingId, c]));
  const rows = (Array.isArray(bookings) ? bookings : [])
    .filter((b) => b && b.status !== 'PENDING_PAYMENT' && b.status !== 'EXPIRED')
    .map((b) => ({ booking: b, consultation: byBooking.get(b.id) ?? null }));
  const live = [], upcoming = [], past = [];
  for (const r of rows) {
    const s = ms(r.booking.startsAt), e = ms(r.booking.endsAt);
    if (r.consultation?.status === 'IN_PROGRESS' || (now >= s - START_EARLY_MS && now < e && !String(r.booking.status).startsWith('CANCELLED'))) live.push(r);
    else if (s > now) upcoming.push(r);
    else past.push(r);
  }
  const asc = (a, b) => ms(a.booking.startsAt) - ms(b.booking.startsAt);
  return { live: live.sort(asc), upcoming: upcoming.sort(asc), past: past.sort((a, b) => -asc(a, b)) };
}

export function canStart(c, now = Date.now()) {
  if (!c || c.status !== 'SCHEDULED') return false;
  const s = ms(c.startsAt), e = ms(c.endsAt);
  return Number.isFinite(s) && now >= s - START_EARLY_MS && (!Number.isFinite(e) || now < e);
}
export const canEnd = (c) => c?.status === 'IN_PROGRESS';

/** Transcript capture is useful only inside the server's acceptance window. */
export function captureOpen(c, now = Date.now()) {
  if (!c) return false;
  const s = ms(c.startsAt), e = ms(c.endsAt);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return false;
  return now >= s - CAPTURE_BEFORE_MS && now <= e + CAPTURE_AFTER_MS;
}

/** Offsets are measured from the window opening so they are never negative. */
export const captureOrigin = (startsAt) => ms(startsAt) - CAPTURE_BEFORE_MS;

/**
 * Turns one recognised utterance into server segments. The sequence comes from the time
 * (1 per 100 ms since the window opened), so a page reload never reuses a number the
 * server already has (duplicates are silently dropped). `used` guards same-tick collisions.
 */
export function makeSegments({ text, startAt, endAt, origin, used = new Set(), language }) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean || !Number.isFinite(origin)) return [];
  const startMs = Math.max(0, Math.round(startAt - origin));
  const endMs = Math.max(startMs, Math.round(endAt - origin));
  const parts = [];
  for (let i = 0; i < clean.length; i += SEGMENT_MAX) parts.push(clean.slice(i, i + SEGMENT_MAX));
  let seq = Math.floor(startMs / 100);
  return parts.map((part) => {
    while (used.has(seq)) seq += 1;
    used.add(seq);
    const s = { sequence: Math.min(seq, SEQUENCE_MAX), startMs, endMs, text: part };
    if (language) s.language = language;
    return s;
  });
}

export function validateReport({ summary, recommendations }) {
  const s = String(summary ?? '').trim();
  const r = String(recommendations ?? '').trim();
  const errors = {};
  if (!s) errors.summary = 'Write a summary before saving.';
  else if (s.length > REPORT_MAX) errors.summary = 'Keep the summary under 20,000 characters.';
  if (r.length > REPORT_MAX) errors.recommendations = 'Keep recommendations under 20,000 characters.';
  return { ok: !Object.keys(errors).length, errors, body: { summary: s, recommendations: r } };
}

/** Which actions a report version allows (DRAFT → APPROVED → RELEASED). */
export function reportActions(r) {
  const st = r?.status;
  return { edit: st === 'DRAFT', approve: st === 'DRAFT', release: st === 'APPROVED', download: st === 'RELEASED' && !!r?.hasPdf };
}
export const latestReport = (list) =>
  (Array.isArray(list) ? [...list].sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0] : undefined) ?? null;

export const STUDIO_ERRORS = {
  BOOKING_NOT_ACTIVE: 'This booking is no longer active.',
  CONSULTATION_STATE: 'The session is not in a state that allows this. Refresh and try again.',
  OUTSIDE_SESSION_WINDOW: 'You can start from 10 minutes before the session until it ends.',
  REPORT_STATE: 'This report has moved on. Refresh to see its current state.',
  SERVICE_UNAVAILABLE: 'Report storage is not configured on the server yet.',
  CONSENT_REQUIRED: 'The client has not allowed transcription for this session.',
  TRANSCRIPT_CLOSED: 'The transcript for this session is closed.',
};
