// Pure helpers for the staff sections of /account: the astrologer profile (PUT /astrologer/profile)
// and the booking schedule (POST /admin/config). Limits mirror the backend validation.

/** Fallback values for the first schedule, matching the backend's CONFIG_DEFAULTS. */
const SCHEDULE_DEFAULTS = {
  timezone: 'Asia/Kolkata', slotTimes: [], windowStartDays: 2, windowEndDays: 30, holdMinutes: 10,
  rescheduleMinHours: 24, sessionPricePaise: 0, currency: 'INR', reminderOffsetMinutes: 60,
  refundPolicy: { tiers: [{ minHours: 24, percent: 100 }, { minHours: 2, percent: 50 }, { minHours: 0, percent: 0 }] },
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

export function profileForm(p) {
  return { displayName: p?.displayName || '', bio: p?.bio || '', languages: (p?.languages || []).join(', ') };
}

export function validateAstroProfile(f) {
  const errors = {};
  const displayName = f.displayName.trim();
  const languages = [...new Set(f.languages.split(',').map((s) => s.trim()).filter(Boolean))];
  if (!displayName) errors.displayName = 'Enter a display name.';
  else if (displayName.length > 80) errors.displayName = 'Keep it to 80 characters.';
  if (f.bio.length > 2000) errors.bio = 'Keep it to 2000 characters.';
  if (languages.length < 1) errors.languages = 'Add at least one language.';
  else if (languages.length > 10) errors.languages = 'At most 10 languages.';
  if (Object.keys(errors).length) return { errors, payload: null };
  return { errors, payload: { displayName, bio: f.bio.trim() || null, languages } };
}

/** "10:00-11:00, 15:30-16:30" -> [{start,end}] or an error message. */
export function parseSlots(text) {
  const parts = text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return { error: 'Add at least one slot, e.g. 10:00-11:00.' };
  if (parts.length > 24) return { error: 'At most 24 slots a day.' };
  const slots = [];
  for (const p of parts) {
    const [start, end] = p.split(/\s*[-–]\s*/);
    if (!HHMM.test(start || '') || !HHMM.test(end || '')) return { error: `"${p}" isn't HH:MM-HH:MM.` };
    if (mins(end) <= mins(start)) return { error: `"${p}" must end after it starts.` };
    slots.push({ start, end });
  }
  slots.sort((a, b) => mins(a.start) - mins(b.start));
  for (let i = 1; i < slots.length; i++) {
    if (mins(slots[i].start) < mins(slots[i - 1].end)) return { error: 'Slots must not overlap.' };
  }
  return { slots };
}

export function scheduleForm(cfg) {
  const c = { ...SCHEDULE_DEFAULTS, ...(cfg || {}) };
  return {
    timezone: c.timezone,
    slots: c.slotTimes.map((s) => `${s.start}-${s.end}`).join(', '),
    price: c.sessionPricePaise ? String(c.sessionPricePaise / 100) : '',
    windowStartDays: String(c.windowStartDays),
    windowEndDays: String(c.windowEndDays),
    holdMinutes: String(c.holdMinutes),
    reason: '',
  };
}

const int = (v) => (/^\d+$/.test(String(v).trim()) ? Number(v) : NaN);

/** Builds the full POST /admin/config body; fields the form doesn't edit are carried from `cfg`. */
export function validateSchedule(f, cfg) {
  const base = { ...SCHEDULE_DEFAULTS, ...(cfg || {}) };
  const errors = {};
  const timezone = f.timezone.trim();
  if (!timezone) errors.timezone = 'Enter an IANA time zone, e.g. Asia/Kolkata.';
  const { slots, error } = parseSlots(f.slots);
  if (error) errors.slots = error;
  const rupees = Number(f.price);
  if (!/^\d+(\.\d{1,2})?$/.test(f.price.trim()) || rupees > 1_000_000) errors.price = 'Enter a price in rupees, e.g. 1500.';
  const ws = int(f.windowStartDays), we = int(f.windowEndDays), hold = int(f.holdMinutes);
  if (Number.isNaN(ws) || ws > 365) errors.windowStartDays = 'Whole days, 0–365.';
  if (Number.isNaN(we) || we < 1 || we > 365) errors.windowEndDays = 'Whole days, 1–365.';
  else if (!errors.windowStartDays && we <= ws) errors.windowEndDays = 'Must be later than the first bookable day.';
  if (Number.isNaN(hold) || hold < 1 || hold > 60) errors.holdMinutes = 'Whole minutes, 1–60.';
  const reason = f.reason.trim();
  if (!reason) errors.reason = 'Say why you are changing it (kept in the audit log).';
  else if (reason.length > 500) errors.reason = 'Keep it to 500 characters.';
  if (Object.keys(errors).length) return { errors, payload: null };
  return {
    errors,
    payload: {
      timezone, slotTimes: slots, sessionPricePaise: Math.round(rupees * 100), currency: base.currency,
      windowStartDays: ws, windowEndDays: we, holdMinutes: hold, rescheduleMinHours: base.rescheduleMinHours,
      refundPolicy: { tiers: base.refundPolicy.tiers.map(({ minHours, percent }) => ({ minHours, percent })) },
      reminderOffsetMinutes: base.reminderOffsetMinutes, reason,
    },
  };
}
