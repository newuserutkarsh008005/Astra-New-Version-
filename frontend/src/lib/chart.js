// Chart form <-> API payload. Mirrors backend createChartSchema limits; the server stays authoritative.

export const EMPTY_CHART_FORM = Object.freeze({
  label: '', fullName: '', dateOfBirth: '', timeOfBirth: '', birthTimeUnknown: false,
  placeText: '', latitude: '', longitude: '', placeTimezone: '',
});

export function chartToForm(c) {
  if (!c) return { ...EMPTY_CHART_FORM };
  return {
    label: c.label ?? '', fullName: c.fullName ?? '', dateOfBirth: c.dateOfBirth ?? '',
    timeOfBirth: c.timeOfBirth ?? '', birthTimeUnknown: !!c.birthTimeUnknown, placeText: c.placeText ?? '',
    latitude: c.latitude == null ? '' : String(c.latitude), longitude: c.longitude == null ? '' : String(c.longitude),
    placeTimezone: c.placeTimezone ?? '',
  };
}

/** Documented chart fields (API.md §3). The payload carries exactly these, nothing else (backend schema is .strict()). */
export const CHART_FIELDS = Object.freeze(['label', 'fullName', 'dateOfBirth', 'timeOfBirth', 'birthTimeUnknown', 'placeText', 'latitude', 'longitude', 'placeTimezone']);

/** Error-code copy for chart mutations. */
export const CHART_ERRORS = Object.freeze({
  CHART_IN_USE: 'This chart is used by an upcoming session, so it can’t be deleted yet.',
  NOT_FOUND: 'This chart no longer exists.',
});

function isRealDate(v) {
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
function isIanaZone(v) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: v }); return true; } catch { return false; }
}

const num = (s) => (String(s).trim() === '' ? null : Number(s));

/** Returns { errors, payload }. payload is null when errors is non-empty. */
export function validateChartForm(f) {
  const e = {};
  const label = f.label.trim(), fullName = f.fullName.trim(), placeText = f.placeText.trim();
  if (!label) e.label = 'Give this chart a label.'; else if (label.length > 60) e.label = 'Keep the label under 60 characters.';
  if (!fullName) e.fullName = 'Enter the full name.'; else if (fullName.length > 120) e.fullName = 'Keep the name under 120 characters.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.dateOfBirth)) e.dateOfBirth = 'Enter the date of birth.';
  else if (!isRealDate(f.dateOfBirth)) e.dateOfBirth = 'Enter a real calendar date.';
  else if (f.dateOfBirth < '1900-01-01') e.dateOfBirth = 'Date must be on or after 1900-01-01.';
  if (!f.birthTimeUnknown && !/^([01]\d|2[0-3]):[0-5]\d$/.test(f.timeOfBirth)) e.timeOfBirth = 'Enter the time of birth, or mark it unknown.';
  if (!placeText) e.placeText = 'Enter the place of birth.'; else if (placeText.length > 200) e.placeText = 'Keep the place under 200 characters.';
  const lat = num(f.latitude), lng = num(f.longitude);
  if (lat !== null && !(lat >= -90 && lat <= 90)) e.latitude = 'Latitude is between -90 and 90.';
  if (lng !== null && !(lng >= -180 && lng <= 180)) e.longitude = 'Longitude is between -180 and 180.';
  if ((lat === null) !== (lng === null) && !e.latitude && !e.longitude) e[lat === null ? 'latitude' : 'longitude'] = 'Enter both coordinates, or neither.';
  const tz = f.placeTimezone.trim();
  if (tz && (tz.length > 64 || !isIanaZone(tz))) e.placeTimezone = 'Use a time zone like Asia/Kolkata.';
  if (Object.keys(e).length) return { errors: e, payload: null };
  return {
    errors: {},
    payload: {
      label, fullName, dateOfBirth: f.dateOfBirth,
      timeOfBirth: f.birthTimeUnknown ? null : f.timeOfBirth, birthTimeUnknown: !!f.birthTimeUnknown,
      placeText, latitude: lat, longitude: lng, placeTimezone: tz || null,
    },
  };
}

export function formatCoord(lat, lng) {
  if (lat == null || lng == null) return null;
  const f = (v, p, n) => `${Math.abs(v).toFixed(2)}°${v >= 0 ? p : n}`;
  return `${f(lat, 'N', 'S')} ${f(lng, 'E', 'W')}`;
}

export function chartMissing(c) {
  const m = [];
  if (c.birthTimeUnknown || !c.timeOfBirth) m.push('birth time');
  if (c.latitude == null || c.longitude == null) m.push('coordinates');
  if (!c.placeTimezone) m.push('time zone');
  return m;
}
