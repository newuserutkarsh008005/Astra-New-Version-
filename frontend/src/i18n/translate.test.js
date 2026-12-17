import { describe, expect, it } from 'vitest';
import { resolveLang, translate } from './translate.js';
import { DICTS, LANGS } from './dict.js';

describe('i18n', () => {
  it('resolves unknown stored values to English', () => {
    expect(resolveLang('hi')).toBe('hi');
    expect(resolveLang('fr')).toBe('en');
    expect(resolveLang(null)).toBe('en');
  });
  it('falls back hinglish -> en -> fallback -> key', () => {
    expect(translate('hi', 'shell.more')).toBe('और');
    expect(translate('hinglish', 'nav./studio')).toBe('Sessions');
    expect(translate('hi', 'missing.key', null, 'Fallback')).toBe('Fallback');
    expect(translate('hi', 'missing.key')).toBe('missing.key');
  });
  it('interpolates vars and leaves unknown placeholders', () => {
    expect(translate('en', 'shell.unread', { n: 3 })).toBe('Notifications, 3 unread');
    expect(translate('en', 'x', { a: 1 }, '{a} {b}')).toBe('1 {b}');
  });
  it('every language key exists in English', () => {
    for (const l of LANGS) for (const k of Object.keys(DICTS[l.key])) if (/^[a-z]+\./.test(k)) expect(DICTS.en[k]).toBeDefined();
  });
});
