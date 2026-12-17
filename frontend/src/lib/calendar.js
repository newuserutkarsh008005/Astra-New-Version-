/** Owner Google Calendar connect (backend feb6623). Pure helpers so they can be unit-tested. */
export const CAL_BINDING_KEY = 'astra.oauth.calendar.binding';
export const CAL_CALLBACK_PATH = '/studio/calendar/callback';

export const CALENDAR_ERRORS = {
  AUTH_NOT_CONFIGURED: 'Calendar connection is not set up on the server yet.',
  CONNECT_FAILED: 'Google did not grant calendar access. Start again and allow every permission.',
  OAUTH_STATE_INVALID: 'This connect request expired or was already used. Start again.',
  GOOGLE_UNAVAILABLE: 'Google could not be reached. Please try again shortly.',
  FORBIDDEN: 'Only the owner astrologer can connect Google Calendar.',
};

/** Only same-app paths are followed after the callback; anything else falls back to the Studio. */
export const safeStudioPath = (p) =>
  typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && !p.includes('\\') ? p : '/studio';

/** Google's own error on the redirect (e.g. user pressed Cancel) → our message code. */
export const calendarCallbackProblem = (params) => {
  if (params.get('error')) return 'CONNECT_FAILED';
  if (!params.get('code') || !params.get('state')) return 'OAUTH_STATE_INVALID';
  return null;
};
