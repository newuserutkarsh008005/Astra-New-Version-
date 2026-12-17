// Account profile helpers (docs/api/API.md §2 PATCH /users/me, §1 /auth/sessions).

/** The only fields PATCH /users/me accepts (the server schema is strict). */
export const PROFILE_FIELDS = Object.freeze(['displayName', 'phone', 'timezone']);

export const E164 = /^\+[1-9][0-9]{6,14}$/;

export function isIanaZone(tz) {
  if (!tz || tz.length > 64) return false;
  try {
    if (typeof Intl.supportedValuesOf === 'function' && Intl.supportedValuesOf('timeZone').includes(tz)) return true;
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const profileToForm = (u) => ({
  displayName: u?.displayName ?? '',
  phone: u?.phone ?? '',
  timezone: u?.timezone ?? '',
});

/**
 * Validates the form and returns only changed fields. payload is null when there are errors
 * or nothing changed (the server requires at least one field).
 */
export function validateProfileForm(form, user) {
  const errors = {};
  const before = profileToForm(user);
  const name = form.displayName.trim();
  const phone = form.phone.replace(/[\s-]/g, '');
  const tz = form.timezone.trim();
  if (!name) errors.displayName = 'Enter your name.';
  else if (name.length > 100) errors.displayName = 'Keep it under 100 characters.';
  if (phone && !E164.test(phone)) errors.phone = 'Use the international format, for example +919876543210.';
  if (tz && !isIanaZone(tz)) errors.timezone = 'Use a time zone like Asia/Kolkata.';
  else if (!tz && before.timezone) errors.timezone = 'Choose a time zone.';
  if (Object.keys(errors).length) return { errors, payload: null };

  const payload = {};
  if (name !== before.displayName) payload.displayName = name;
  if (phone !== before.phone) payload.phone = phone || null;
  if (tz && tz !== before.timezone) payload.timezone = tz;
  return { errors, payload: Object.keys(payload).length ? payload : null };
}

export const PROFILE_ERRORS = Object.freeze({
  NOT_FOUND: 'That device is already signed out.',
});

/** A short, readable device name from a user agent string. Unknown agents get a neutral label. */
export function deviceLabel(ua) {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS'
    : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser || os || 'Unknown device';
}

/** Current device first, then most recently used. */
export function sortSessions(list = []) {
  return [...list].sort((a, b) => (b.current === true) - (a.current === true) || String(b.lastUsedAt).localeCompare(String(a.lastUsedAt)));
}
