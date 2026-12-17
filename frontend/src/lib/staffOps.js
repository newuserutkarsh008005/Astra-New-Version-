// Pure helpers for the Studio management and Admin console pages. Limits mirror the backend's zod schemas.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const BOOKING_STATUSES = [
  'PENDING_PAYMENT', 'CONFIRMED', 'AWAITING_COMPLETION', 'COMPLETED', 'NO_SHOW_REPORTED', 'DISPUTED',
  'NO_SHOW_CUSTOMER', 'NO_SHOW_ASTROLOGER', 'EXPIRED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_ASTROLOGER',
  'CANCELLED_BY_ADMIN',
];
export const USER_STATUSES = ['ACTIVE', 'SUSPENDED', 'DELETION_PENDING', 'DELETED'];

const realDate = (s) => DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Trimmed reason, or an error key. */
export function checkReason(text, { required = true, min = 1, max = 500 } = {}) {
  const v = String(text ?? '').trim();
  if (!v) return required ? { error: 'Enter a reason.' } : { value: undefined };
  if (v.length < min) return { error: `Use at least ${min} characters.` };
  if (v.length > max) return { error: `Use at most ${max} characters.` };
  return { value: v };
}

/** POST /availability/blocks body: { date, start?, note? }. Empty start blocks the whole day. */
export function validateBlock(f) {
  const errors = {};
  const date = String(f.date ?? '').trim();
  const start = String(f.start ?? '').trim();
  if (!realDate(date)) errors.date = 'Pick a date.';
  if (start && !HHMM.test(start)) errors.start = 'Use 24-hour HH:MM.';
  const note = checkReason(f.note, { required: false });
  if (note.error) errors.note = note.error;
  if (Object.keys(errors).length) return { errors, payload: null };
  const payload = { date };
  if (start) payload.start = start;
  if (note.value) payload.note = note.value;
  return { errors, payload };
}

/** "1,250.50" rupees → 125050 paise; null when not a positive amount. */
export function rupeesToPaise(text) {
  const v = String(text ?? '').replace(/[,\s₹]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const paise = Math.round(Number(v) * 100);
  return paise > 0 ? paise : null;
}

/** Local date + HH:MM → ISO instant, or null. */
export function localToIso(date, time) {
  if (!realDate(String(date ?? '')) || !HHMM.test(String(time ?? ''))) return null;
  const d = new Date(`${date}T${time}:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Refund amount the admin may still issue for a payment. */
export function refundable(grossPaise, refunds = []) {
  const used = refunds.filter((r) => !['FAILED', 'REJECTED'].includes(r.status)).reduce((s, r) => s + (r.amountPaise || 0), 0);
  return Math.max(0, (grossPaise || 0) - used);
}

/** Date range presets for the analytics overview: { from, to } as YYYY-MM-DD (to inclusive → next day for the query). */
export function rangePreset(days, now = new Date()) {
  const to = new Date(now); const from = new Date(now);
  from.setDate(from.getDate() - (days - 1));
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from: fmt(from), to: fmt(to) };
}

/** Headline numbers from GET /admin/analytics/overview. */
export function overviewTotals(o) {
  const by = o?.bookingsByStatus ?? {};
  const total = Object.values(by).reduce((s, n) => s + n, 0);
  const completed = by.COMPLETED ?? 0;
  const cancelled = Object.entries(by).filter(([k]) => k.startsWith('CANCELLED')).reduce((s, [, n]) => s + n, 0);
  const upcoming = (by.CONFIRMED ?? 0) + (by.AWAITING_COMPLETION ?? 0);
  return {
    total, completed, cancelled, upcoming,
    net: o?.revenue?.netPaise ?? 0, gross: o?.revenue?.grossPaise ?? 0, refunded: o?.revenue?.refundedPaise ?? 0,
    payments: o?.revenue?.capturedPayments ?? 0,
    reviews: o?.reviews?.count ?? 0, rating: o?.reviews?.averageRating ?? null,
  };
}

/** Status of the API from /health and /ready probes. */
export function systemState(health, ready) {
  const up = health?.ok && health.body?.data?.status === 'ok';
  const isReady = ready?.ok && ready.body?.status === 'ready';
  return {
    api: health == null ? 'checking' : up ? 'up' : 'down',
    database: ready == null ? 'checking' : isReady ? 'up' : 'down',
    uptimeSeconds: up ? health.body.data.uptimeSeconds ?? null : null,
  };
}

/** "3d 4h", "12m" from seconds. */
export function formatUptime(sec) {
  if (sec == null || !Number.isFinite(sec)) return '—';
  const d = Math.floor(sec / 86400); const h = Math.floor((sec % 86400) / 3600); const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

/** Which actions the astrologer may take on a booking. */
export function astroBookingActions(b, now = Date.now()) {
  const future = b && new Date(b.startsAt).getTime() > now;
  const open = b?.status === 'CONFIRMED';
  return { propose: Boolean(open && future && !b.proposal), cancel: Boolean(open && future) };
}

export const ADMIN_ERRORS = {
  CANNOT_MODERATE_SELF: 'You cannot suspend your own account.',
  PROTECTED_ACCOUNT: 'This account is protected and cannot be suspended.',
  INVALID_STATUS_TRANSITION: 'This account is not in a state that allows that change.',
  TRANSCRIPT_UNAVAILABLE: 'There is no transcript for this session yet.',
  AI_JOB_ACTIVE: 'AI processing is already running for this session.',
  SLOT_HAS_BOOKINGS: 'A booking holds this time. Cancel or reschedule it first.',
};

/** "12.3 MB" from bytes. */
export function formatBytes(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0; let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return `${i ? v.toFixed(1) : v} ${units[i]}`;
}

/** Queue health from GET /admin/system/jobs: counts per queue plus total failures. */
export function jobsSummary(j) {
  const queues = [
    ['Outbox events', j?.outbox], ['AI jobs', j?.aiJobs], ['Notifications', j?.notificationDeliveries],
  ].map(([name, q]) => {
    const by = q?.byStatus ?? {};
    return { name, byStatus: by, failed: by.FAILED ?? 0, pending: (by.PENDING ?? 0) + (by.PROCESSING ?? 0) };
  });
  return { queues, failed: queues.reduce((s, q) => s + q.failed, 0) };
}

/** Service form → { errors, payload } for POST/PATCH /astrologer/services (ADR 0016 limits). */
export function validateService(f) {
  const errors = {};
  const name = String(f?.name ?? '').trim();
  const description = String(f?.description ?? '').trim();
  const duration = Number(f?.durationMinutes);
  const pricePaise = rupeesToPaise(f?.price);
  if (!name) errors.name = 'Enter a name.';
  else if (name.length > 80) errors.name = 'Keep the name under 80 characters.';
  if (description.length > 1000) errors.description = 'Keep the description under 1000 characters.';
  if (!Number.isInteger(duration) || duration < 15 || duration > 480) errors.durationMinutes = 'Duration must be 15–480 minutes.';
  if (!pricePaise) errors.price = 'Enter a price above zero.';
  if (Object.keys(errors).length) return { errors, payload: null };
  return { errors, payload: { name, description: description || null, durationMinutes: duration, pricePaise } };
}

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** Checks a PDF before upload: size and the %PDF- signature (first bytes as a Uint8Array). Returns an error message or null. */
export function checkPdf(size, head) {
  if (!size) return 'Choose a PDF file.';
  if (size > MAX_ATTACHMENT_BYTES) return 'The PDF must be 10 MB or smaller.';
  const sig = [0x25, 0x50, 0x44, 0x46, 0x2d];
  if (!head || sig.some((b, i) => head[i] !== b)) return 'That file is not a PDF.';
  return null;
}
