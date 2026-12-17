import { describe, expect, it } from 'vitest';
import { consentBody, consentLocked, effectiveConsent, findByBooking, joinUrl, shouldPoll, statusLabel } from './consultation.js';
import { CONSENT_TEXT_VERSION } from '../config/consent.js';

const START = '2026-12-20T10:00:00.000Z';
const t = Date.parse(START);

describe('consultation helpers', () => {
  it('locks consent exactly at startsAt', () => {
    expect(consentLocked(START, t - 1)).toBe(false);
    expect(consentLocked(START, t)).toBe(true);
    expect(consentLocked(START, t + 1)).toBe(true);
    expect(consentLocked(null, t)).toBe(false);
  });
  it('builds the consent body', () => {
    expect(consentBody('TRANSCRIPTION', true)).toEqual({ scope: 'TRANSCRIPTION', allow: true, textVersion: CONSENT_TEXT_VERSION });
    expect(consentBody('AI_PROCESSING', 'yes').allow).toBe(false);
    expect(() => consentBody('OTHER', true)).toThrow();
  });
  it('reads effective consent; missing scope = none', () => {
    const recs = [{ scope: 'TRANSCRIPTION', effective: true }, { scope: 'AI_PROCESSING', effective: false }];
    expect(effectiveConsent(recs, 'TRANSCRIPTION')).toBe(true);
    expect(effectiveConsent(recs, 'AI_PROCESSING')).toBe(false);
    expect(effectiveConsent([], 'TRANSCRIPTION')).toBe(false);
    expect(effectiveConsent(undefined, 'TRANSCRIPTION')).toBe(false);
  });
  it('finds by booking', () => {
    expect(findByBooking([{ id: 'c1', bookingId: 'b1' }], 'b1').id).toBe('c1');
    expect(findByBooking([{ id: 'c1', bookingId: 'b1' }], 'b2')).toBeNull();
    expect(findByBooking(null, 'b1')).toBeNull();
  });
  it('polls only when needed', () => {
    expect(shouldPoll(null, START, t - 86_400_000)).toBe(true);
    expect(shouldPoll({ meetReady: false, startsAt: START }, START, t - 31 * 60_000)).toBe(false);
    expect(shouldPoll({ meetReady: false, startsAt: START }, START, t - 29 * 60_000)).toBe(true);
    expect(shouldPoll({ meetReady: true, startsAt: START }, START, t)).toBe(false);
    expect(shouldPoll({ meetReady: false, status: 'ENDED' }, START, t)).toBe(false);
  });
  it('join url needs both flag and url', () => {
    expect(joinUrl({ meetReady: true, meetJoinUrl: 'https://meet.google.com/x' })).toBe('https://meet.google.com/x');
    expect(joinUrl({ meetReady: true, meetJoinUrl: null })).toBeNull();
    expect(joinUrl({ meetReady: false, meetJoinUrl: 'https://x' })).toBeNull();
  });
  it('labels status neutrally', () => {
    expect(statusLabel('IN_PROGRESS')).toBe('In progress');
    expect(statusLabel('WEIRD')).toBe('WEIRD');
  });
});
