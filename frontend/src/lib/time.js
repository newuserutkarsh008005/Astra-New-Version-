/** Times arrive as ISO UTC strings. Display them in the viewer's (or a given IANA) timezone. */
export const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const toDate = (iso) => {
  const d = iso instanceof Date ? iso : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
};

export function formatDate(iso, { timeZone = localTimeZone(), locale = 'en-IN' } = {}) {
  const d = toDate(iso);
  return d ? new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(d) : '';
}

export function formatTime(iso, { timeZone = localTimeZone(), locale = 'en-IN' } = {}) {
  const d = toDate(iso);
  return d ? new Intl.DateTimeFormat(locale, { timeZone, hour: 'numeric', minute: '2-digit' }).format(d) : '';
}

export function formatDateTime(iso, opts = {}) {
  const d = toDate(iso);
  return d ? `${formatDate(d, opts)}, ${formatTime(d, opts)}` : '';
}

/** "in 3 hours", "2 days ago". */
export function formatRelative(iso, { now = Date.now(), locale = 'en-IN' } = {}) {
  const d = toDate(iso);
  if (!d) return '';
  const diff = (d.getTime() - now) / 1000;
  const units = [['year', 31_536_000], ['month', 2_592_000], ['day', 86_400], ['hour', 3600], ['minute', 60]];
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  for (const [unit, secs] of units) if (Math.abs(diff) >= secs) return rtf.format(Math.round(diff / secs), unit);
  return rtf.format(Math.round(diff), 'second');
}

/** Whole seconds until `iso`, never negative. For hold countdowns. */
export const secondsUntil = (iso, now = Date.now()) => {
  const d = toDate(iso);
  return d ? Math.max(0, Math.floor((d.getTime() - now) / 1000)) : 0;
};
