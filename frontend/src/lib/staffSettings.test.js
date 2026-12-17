import { describe, expect, it } from 'vitest';
import { parseSlots, scheduleForm, validateAstroProfile, validateSchedule } from './staffSettings.js';

describe('staff settings', () => {
  it('parses, sorts and rejects overlapping slots', () => {
    expect(parseSlots('15:00-16:00, 10:00-11:00').slots).toEqual([{ start: '10:00', end: '11:00' }, { start: '15:00', end: '16:00' }]);
    expect(parseSlots('10:00-11:00, 10:30-11:30').error).toMatch(/overlap/);
    expect(parseSlots('11:00-10:00').error).toMatch(/end after/);
    expect(parseSlots('').error).toBeTruthy();
  });
  it('builds a full config body with a reason', () => {
    const f = { ...scheduleForm(null), slots: '10:00-11:00', price: '1500', reason: 'Open bookings' };
    const { payload } = validateSchedule(f, null);
    expect(payload).toMatchObject({ timezone: 'Asia/Kolkata', sessionPricePaise: 150000, currency: 'INR', windowStartDays: 2, windowEndDays: 30, reason: 'Open bookings' });
    expect(payload.refundPolicy.tiers.some((t) => t.minHours === 0)).toBe(true);
  });
  it('requires a reason and a sane window', () => {
    const { errors } = validateSchedule({ ...scheduleForm(null), slots: '10:00-11:00', price: '10', windowStartDays: '5', windowEndDays: '3' }, null);
    expect(errors.reason).toBeTruthy();
    expect(errors.windowEndDays).toBeTruthy();
  });
  it('validates the astrologer profile', () => {
    expect(validateAstroProfile({ displayName: ' A ', bio: '', languages: 'Hindi, English, Hindi' }).payload).toEqual({ displayName: 'A', bio: null, languages: ['Hindi', 'English'] });
    expect(validateAstroProfile({ displayName: '', bio: '', languages: '' }).errors).toHaveProperty('languages');
  });
});
