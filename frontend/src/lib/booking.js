// Pure helpers for the booking flow: dates are 'YYYY-MM-DD' strings in the astrologer's timezone.

export function todayIn(timeZone, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** First and last bookable dates, from the server's availability config. */
export function bookingWindow(config, now = new Date()) {
  const today = todayIn(config.timezone, now);
  return { from: addDays(today, config.windowStartDays), to: addDays(today, config.windowEndDays), today };
}

/** 'YYYY-MM' of a date. */
export const monthOf = (ymd) => ymd.slice(0, 7);

export function shiftMonth(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** Calendar cells for a month, weeks starting Monday; padding cells are null. */
export function monthGrid(ym) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = Array(lead).fill(null);
  for (let d = 1; d <= days; d += 1) cells.push(`${ym}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function monthLabel(ym, locale = 'en-IN') {
  const [y, m] = ym.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** Map of date -> available slots, sorted by start. */
export function openSlotsByDate(slots = []) {
  const map = new Map();
  for (const s of slots) {
    if (!s.available) continue;
    if (!map.has(s.date)) map.set(s.date, []);
    map.get(s.date).push(s);
  }
  for (const list of map.values()) list.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return map;
}

/** Plain-language refund policy lines from the server's tiers. */
export function refundLines(tiers = []) {
  const sorted = [...tiers].sort((a, b) => b.minHours - a.minHours);
  return sorted.map((t, i) => {
    const prev = sorted[i - 1];
    if (t.percent === 0) return `No refund if cancelled less than ${prev ? prev.minHours : t.minHours} hours before.`;
    if (!prev) return `${t.percent}% refund if cancelled ${t.minHours}+ hours before.`;
    return `${t.percent}% refund if cancelled ${t.minHours}–${prev.minHours} hours before.`;
  });
}

/** The soonest open slot, or null. */
export function nextOpenSlot(slots = []) {
  return slots.filter((s) => s.available).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] || null;
}

/** A booking that is a hold still awaiting payment, and not yet expired. */
export const isLiveHold = (b, now = Date.now()) =>
  b?.status === 'PENDING_PAYMENT' && !!b.holdExpiresAt && new Date(b.holdExpiresAt).getTime() > now;

/** The soonest upcoming confirmed booking or live hold. */
export function nextBooking(bookings = [], now = Date.now()) {
  return bookings
    .filter((b) => (b.status === 'CONFIRMED' || isLiveHold(b, now)) && new Date(b.startsAt).getTime() > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] || null;
}

// ---- Sessions (Phase 2): eligibility mirrors the documented API rules; the server stays authoritative. ----

const ms = (iso) => new Date(iso).getTime();
const hoursUntil = (iso, now) => (ms(iso) - now) / 3_600_000;

/** An astrologer's proposed new time that has not yet expired. */
export const hasOpenProposal = (b, now = Date.now()) =>
  b?.status === 'CONFIRMED' && !!b.proposal?.startsAt && (!b.proposal.expiresAt || ms(b.proposal.expiresAt) > now);

/** Customers may cancel a confirmed session that has not started. */
export const canCancel = (b, now = Date.now()) => b?.status === 'CONFIRMED' && ms(b.startsAt) > now;

/**
 * Why a reschedule is not possible, or null when it is.
 * Reasons: 'status' | 'proposal' | 'limit' | 'late'. `minHours` comes from the public config.
 */
export function rescheduleBlock(b, minHours, now = Date.now()) {
  if (b?.status !== 'CONFIRMED') return 'status';
  if (hasOpenProposal(b, now)) return 'proposal';
  if ((b.rescheduleCount ?? 0) >= 1) return 'limit';
  if (hoursUntil(b.startsAt, now) < (minHours ?? 0)) return 'late';
  return null;
}

/** Refund percent the policy tiers give for cancelling now (largest minHours tier that has been reached). */
export function refundEstimate(tiers = [], startsAt, now = Date.now()) {
  const h = hoursUntil(startsAt, now);
  const hit = [...tiers].sort((a, b) => b.minHours - a.minHours).find((t) => h >= t.minHours);
  return hit ? hit.percent : 0;
}

const UPCOMING = new Set(['CONFIRMED', 'AWAITING_COMPLETION', 'NO_SHOW_REPORTED', 'DISPUTED']);

/** Split bookings into upcoming (soonest first) and past (newest first). Expired holds are past. */
export function splitSessions(bookings = [], now = Date.now()) {
  const upcoming = [];
  const past = [];
  for (const b of bookings) {
    const live = isLiveHold(b, now) || (UPCOMING.has(b.status) && (b.status !== 'CONFIRMED' || ms(b.endsAt ?? b.startsAt) > now));
    (live ? upcoming : past).push(b);
  }
  upcoming.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  past.sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  return { upcoming, past };
}

/** A PENDING_PAYMENT whose hold has lapsed but the server has not yet marked EXPIRED. */
export const isLapsedHold = (b, now = Date.now()) => b?.status === 'PENDING_PAYMENT' && !isLiveHold(b, now);

export const SESSION_ERRORS = {
  NOT_RESCHEDULABLE: 'This session can no longer be rescheduled.',
  PROPOSAL_PENDING: 'Your astrologer has proposed a new time. Please accept or decline it first.',
  RESCHEDULE_LIMIT_REACHED: 'You have already used your one free reschedule for this session.',
  RESCHEDULE_TOO_LATE: 'It’s too close to the session to reschedule.',
  SAME_SLOT: 'That is already your session time. Please choose a different slot.',
  SLOT_UNAVAILABLE: 'That time was just taken. Please choose another slot.',
  OUTSIDE_BOOKING_WINDOW: 'That time is outside the booking window. Please choose another slot.',
  NO_OPEN_PROPOSAL: 'That proposal is no longer open. It may have expired or already been answered.',
  CONCURRENT_UPDATE: 'This session changed while you were looking. Reload and try again.',
  INVALID_STATUS_TRANSITION: 'This session’s status has changed, so that action isn’t available any more.',
  CONFIG_MISSING: 'Bookings aren’t set up yet. Please try again later.',
};
