import { describe, it, expect } from 'vitest';
import { safeNext } from '../auth/safeNext.js';
import { callbackProblem, CALLBACK_MESSAGES } from '../pages/authErrors.js';
import { NAV_ITEMS, visibleNav } from './nav.js';
import { statusMeta } from '../ui/status.js';

describe('safeNext', () => {
  it('allows same-site paths only', () => {
    expect(safeNext('/home')).toBe('/home');
    expect(safeNext('/bookings/1?x=2')).toBe('/bookings/1?x=2');
    for (const bad of ['//evil.com', 'https://evil.com', 'javascript:alert(1)', '', null, '/a b', `/${'a'.repeat(250)}`]) expect(safeNext(bad)).toBe('/home');
  });
});

describe('callbackProblem', () => {
  const p = (q) => new URLSearchParams(q);
  it('maps Google and missing params', () => {
    expect(callbackProblem(p('error=access_denied'))).toEqual({ code: 'access_denied' });
    expect(callbackProblem(p('error=server_error'))).toEqual({ code: 'LOGIN_FAILED' });
    expect(callbackProblem(p('code=1'))).toEqual({ code: 'OAUTH_STATE_INVALID' });
    expect(callbackProblem(p('code=1&state=2'))).toBeNull();
  });
  it('has copy for every backend auth code', () => {
    for (const c of ['OAUTH_STATE_INVALID', 'LOGIN_FAILED', 'INVALID_REFRESH_TOKEN', 'ACCOUNT_DISABLED', 'EMAIL_IN_USE', 'AUTH_NOT_CONFIGURED', 'GOOGLE_UNAVAILABLE', 'access_denied']) expect(CALLBACK_MESSAGES[c]).toBeTruthy();
  });
});

describe('nav', () => {
  it('hides routes that are not built, labels the single astrologer', () => {
    expect(visibleNav().every((i) => i.ready)).toBe(true);
    expect(NAV_ITEMS.find((i) => i.to === '/astrologer')?.label).toBe('Your Astrologer');
  });
});

describe('statusMeta', () => {
  it('falls back for unknown statuses', () => {
    expect(statusMeta('SOMETHING_NEW')).toEqual({ label: 'something new', tone: 'muted' });
  });
});
