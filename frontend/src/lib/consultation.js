import { CONSENT_TEXT_VERSION } from '../config/consent.js';

/** Consent scopes the API accepts (docs/api/API.md §8). */
export const CONSENT_SCOPES = Object.freeze(['TRANSCRIPTION', 'AI_PROCESSING']);
export const POLL_MS = 60_000;
const POLL_WINDOW_MS = 30 * 60_000;

const ms = (iso) => (iso ? Date.parse(iso) : NaN);

/** The API has no booking→consultation lookup (A6): match on bookingId in the list. */
export function findByBooking(list, bookingId) {
  if (!Array.isArray(list) || !bookingId) return null;
  return list.find((c) => c?.bookingId === bookingId) ?? null;
}

/** Withdrawal is refused from startsAt onward (CONSENT_LOCKED), so lock at the boundary inclusive. */
export function consentLocked(startsAt, now = Date.now()) {
  const t = ms(startsAt);
  return Number.isFinite(t) && now >= t;
}

/** Poll while the consultation is missing, or the Meet link isn't ready and the start is < 30 min away. */
export function shouldPoll(c, startsAt, now = Date.now()) {
  if (c && (c.meetReady || c.status === 'ENDED')) return false;
  if (!c) return true;
  const t = ms(startsAt ?? c.startsAt);
  return Number.isFinite(t) && t - now <= POLL_WINDOW_MS;
}

export function consentBody(scope, allow) {
  if (!CONSENT_SCOPES.includes(scope)) throw new Error(`Unknown consent scope: ${scope}`);
  return { scope, allow: allow === true, textVersion: CONSENT_TEXT_VERSION };
}

/** GET returns only existing records; a missing scope means no consent. */
export function effectiveConsent(records, scope) {
  if (!Array.isArray(records)) return false;
  return records.some((r) => r?.scope === scope && r.effective === true);
}

/** A join link is shown only when the server says it's ready and actually sent a URL. */
export const joinUrl = (c) => (c?.meetReady && typeof c.meetJoinUrl === 'string' && c.meetJoinUrl ? c.meetJoinUrl : null);

const STATUS = { SCHEDULED: 'Scheduled', IN_PROGRESS: 'In progress', ENDED: 'Ended' };
/** Enum values aren't documented (A4): known ones get a label, others show as-is. */
export const statusLabel = (s) => STATUS[s] ?? (typeof s === 'string' ? s : 'Unknown');

export const CONSULT_ERRORS = {
  CONSENT_LOCKED: 'Consent can no longer be withdrawn because the session has started.',
  BOOKING_NOT_ACTIVE: 'This booking is no longer active.',
  CONSULTATION_STATE: 'The session is not in a state that allows this.',
  OUTSIDE_SESSION_WINDOW: 'This can only be done during the session window.',
};
