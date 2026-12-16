// Time-zone arithmetic for slot times (D-11, D-17, D-18). Slot times are wall-clock "HH:MM" in the
// configured IANA zone (Asia/Kolkata by default); instants are stored in UTC. Built on Intl only,
// so it needs no dependency. Zones with DST are handled by re-checking the offset after the guess.

const DAY_MS = 86_400_000;
const formatters = new Map();

function formatter(timeZone) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

function parts(instant, timeZone) {
  const out = {};
  for (const { type, value } of formatter(timeZone).formatToParts(instant)) out[type] = value;
  return out;
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds (IST → +19 800 000). */
export function offsetMs(instant, timeZone) {
  const p = parts(instant, timeZone);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The calendar date ("YYYY-MM-DD") of `instant` in `timeZone`. */
export function localDate(instant, timeZone) {
  const p = parts(instant, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** The wall-clock time ("HH:MM") of `instant` in `timeZone`. */
export function localTime(instant, timeZone) {
  const p = parts(instant, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** The UTC instant of wall-clock `hhmm` on `dateStr` in `timeZone`. */
export function zonedToUtc(dateStr, hhmm, timeZone) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let result = guess - offsetMs(new Date(guess), timeZone);
  const corrected = guess - offsetMs(new Date(result), timeZone);
  if (corrected !== result) result = corrected;
  return new Date(result);
}

/** `dateStr` plus `days` calendar days. */
export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Every date from `from` to `to`, both included. */
export function dateRange(from, to) {
  const out = [];
  for (let day = from; day <= to; day = addDays(day, 1)) out.push(day);
  return out;
}

/** A @db.Date column value for `dateStr` (midnight UTC, as Prisma stores dates). */
export const toDateColumn = (dateStr) => new Date(`${dateStr}T00:00:00Z`);
export const fromDateColumn = (date) => date.toISOString().slice(0, 10);

export function isIanaTimeZone(value) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function isRealDate(value) {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Minutes since midnight for "HH:MM". */
export const minutesOf = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
