import { describe, expect, it } from 'vitest';
import { installHint, isIos, isIosSafari, wasDismissedRecently } from './pwa.js';

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const DAY = 24 * 60 * 60 * 1000;

describe('isIos', () => {
  it('detects iPhone and iPadOS-as-Mac', () => {
    expect(isIos({ userAgent: IPHONE_SAFARI })).toBe(true);
    expect(isIos({ userAgent: IPAD_DESKTOP, maxTouchPoints: 5 })).toBe(true);
  });
  it('rejects a real Mac and Android', () => {
    expect(isIos({ userAgent: IPAD_DESKTOP, maxTouchPoints: 0 })).toBe(false);
    expect(isIos({ userAgent: ANDROID })).toBe(false);
  });
  it('only treats Safari as able to add to home screen', () => {
    expect(isIosSafari({ userAgent: IPHONE_SAFARI })).toBe(true);
    expect(isIosSafari({ userAgent: IPHONE_CHROME })).toBe(false);
  });
});

describe('wasDismissedRecently', () => {
  const now = 100 * DAY;
  it('honours the cool-off window', () => {
    expect(wasDismissedRecently(now - 3 * DAY, now)).toBe(true);
    expect(wasDismissedRecently(now - 15 * DAY, now)).toBe(false);
  });
  it('ignores missing or junk values', () => {
    expect(wasDismissedRecently(null, now)).toBe(false);
    expect(wasDismissedRecently('abc', now)).toBe(false);
  });
});

describe('installHint', () => {
  const now = 100 * DAY;
  it('shows nothing once installed', () => {
    expect(installHint({ standalone: true, canPrompt: true, now })).toBe(null);
  });
  it('prefers the native browser prompt', () => {
    expect(installHint({ canPrompt: true, userAgent: ANDROID, now })).toBe('native');
  });
  it('shows iOS instructions in Safari only', () => {
    expect(installHint({ userAgent: IPHONE_SAFARI, now })).toBe('ios');
    expect(installHint({ userAgent: IPHONE_CHROME, now })).toBe(null);
  });
  it('stays quiet after a recent dismissal', () => {
    expect(installHint({ canPrompt: true, dismissedAt: now - DAY, now })).toBe(null);
  });
});
