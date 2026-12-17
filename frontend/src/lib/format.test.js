import { describe, it, expect } from 'vitest';
import { formatPaise } from './money.js';
import { formatDate, formatTime, formatRelative, secondsUntil } from './time.js';
import { CONSENT_TEXT_VERSION, CONSENT_APPROVED, DEV_CONSENT, canSubmitConsent } from '../config/consent.js';

describe('money', () => {
  it('formats paise without computing prices', () => {
    expect(formatPaise(150000)).toBe('₹1,500');
    expect(formatPaise(150050)).toBe('₹1,500.50');
    expect(formatPaise(1.5)).toBe('');
    expect(formatPaise(null)).toBe('');
  });
});

describe('time', () => {
  const iso = '2026-12-17T10:30:00.000Z';
  it('formats in a given time zone', () => {
    expect(formatDate(iso, { timeZone: 'Asia/Kolkata' })).toMatch(/17 Dec,? 2026/);
    expect(formatTime(iso, { timeZone: 'Asia/Kolkata' })).toMatch(/4:00/);
    expect(formatDate('nope')).toBe('');
  });
  it('relative and countdown', () => {
    const now = Date.parse(iso);
    expect(formatRelative('2026-12-17T13:30:00.000Z', { now })).toBe('in 3 hours');
    expect(secondsUntil('2026-12-17T10:31:00.000Z', now)).toBe(60);
    expect(secondsUntil('2026-12-17T10:00:00.000Z', now)).toBe(0);
  });
});

describe('consent draft', () => {
  it('is not approved; only a dev build may submit it, under a -dev version', () => {
    expect(CONSENT_APPROVED).toBe(false);
    expect(DEV_CONSENT).toBe(import.meta.env.DEV === true);
    expect(canSubmitConsent()).toBe(DEV_CONSENT);
    expect(CONSENT_TEXT_VERSION).toBe(DEV_CONSENT ? 'consent-v1-dev' : 'consent-v1');
  });
});
