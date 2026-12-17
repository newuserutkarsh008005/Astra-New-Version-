import { describe, expect, it } from 'vitest';
import { PROFILE_FIELDS, deviceLabel, isIanaZone, profileToForm, sortSessions, validateProfileForm } from './profile.js';

const user = { displayName: 'Asha', phone: null, timezone: 'Asia/Kolkata', email: 'x' };

describe('profile form', () => {
  it('sends only changed, documented fields', () => {
    const f = { ...profileToForm(user), displayName: ' Asha K ', phone: '+91 98765 43210' };
    const { payload } = validateProfileForm(f, user);
    expect(payload).toEqual({ displayName: 'Asha K', phone: '+919876543210' });
    for (const k of Object.keys(payload)) expect(PROFILE_FIELDS).toContain(k);
  });
  it('returns no payload when nothing changed', () => {
    expect(validateProfileForm(profileToForm(user), user).payload).toBeNull();
  });
  it('clears phone with null', () => {
    const u = { ...user, phone: '+919876543210' };
    expect(validateProfileForm({ ...profileToForm(u), phone: '' }, u).payload).toEqual({ phone: null });
  });
  it('blocks bad phone, zone and empty name', () => {
    const { errors, payload } = validateProfileForm({ displayName: ' ', phone: '98765', timezone: 'Mars/Base' }, user);
    expect(payload).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(['displayName', 'phone', 'timezone']);
  });
  it('checks IANA zones', () => {
    expect(isIanaZone('Asia/Kolkata')).toBe(true);
    expect(isIanaZone('Nope/Zone')).toBe(false);
    expect(isIanaZone('')).toBe(false);
  });
});

describe('sessions', () => {
  it('labels devices', () => {
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit Chrome/120 Safari/537')).toBe('Chrome on macOS');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17) Version/17 Safari/604')).toBe('Safari on iOS');
    expect(deviceLabel(null)).toBe('Unknown device');
  });
  it('puts the current device first', () => {
    const s = sortSessions([{ id: 'a', lastUsedAt: '2026-12-02' }, { id: 'b', current: true, lastUsedAt: '2026-01-01' }, { id: 'c', lastUsedAt: '2026-12-09' }]);
    expect(s.map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
});
