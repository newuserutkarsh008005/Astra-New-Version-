import { describe, expect, it } from 'vitest';
import { astroBookingActions, checkReason, formatBytes, jobsSummary, formatUptime, localToIso, overviewTotals, rangePreset, refundable, rupeesToPaise, systemState, validateBlock } from './staffOps.js';

describe('staffOps', () => {
  it('validates reasons', () => {
    expect(checkReason('  ').error).toBeTruthy();
    expect(checkReason('', { required: false })).toEqual({ value: undefined });
    expect(checkReason('ab', { min: 3 }).error).toBeTruthy();
    expect(checkReason(' ok ').value).toBe('ok');
    expect(checkReason('x'.repeat(501)).error).toBeTruthy();
  });
  it('builds block payloads', () => {
    expect(validateBlock({ date: '2026-12-20' }).payload).toEqual({ date: '2026-12-20' });
    expect(validateBlock({ date: '2026-12-20', start: '10:00', note: ' trip ' }).payload).toEqual({ date: '2026-12-20', start: '10:00', note: 'trip' });
    expect(validateBlock({ date: '2026-02-30' }).errors.date).toBeTruthy();
    expect(validateBlock({ date: '2026-12-20', start: '25:00' }).errors.start).toBeTruthy();
  });
  it('converts rupees to paise', () => {
    expect(rupeesToPaise('1,250.50')).toBe(125050);
    expect(rupeesToPaise('₹ 10')).toBe(1000);
    expect(rupeesToPaise('0')).toBeNull();
    expect(rupeesToPaise('1.234')).toBeNull();
    expect(rupeesToPaise('abc')).toBeNull();
  });
  it('converts local date and time', () => {
    expect(localToIso('2026-12-20', '10:30')).toBe(new Date('2026-12-20T10:30:00').toISOString());
    expect(localToIso('2026-12-20', '')).toBeNull();
  });
  it('computes refundable amount, ignoring failed refunds', () => {
    expect(refundable(10000, [{ amountPaise: 3000, status: 'PROCESSED' }, { amountPaise: 5000, status: 'FAILED' }])).toBe(7000);
    expect(refundable(1000, [{ amountPaise: 2000, status: 'PENDING' }])).toBe(0);
  });
  it('builds range presets', () => {
    expect(rangePreset(7, new Date(2026, 11, 17))).toEqual({ from: '2026-12-11', to: '2026-12-17' });
  });
  it('summarises the analytics overview', () => {
    const t = overviewTotals({ bookingsByStatus: { COMPLETED: 3, CONFIRMED: 2, CANCELLED_BY_ADMIN: 1, CANCELLED_BY_CUSTOMER: 1 }, revenue: { netPaise: 900, grossPaise: 1000, refundedPaise: 100, capturedPayments: 4 }, reviews: { count: 2, averageRating: 4.5 } });
    expect(t).toMatchObject({ total: 7, completed: 3, cancelled: 2, upcoming: 2, net: 900, payments: 4, rating: 4.5 });
    expect(overviewTotals(null).total).toBe(0);
  });
  it('reads system state', () => {
    expect(systemState(null, null)).toEqual({ api: 'checking', database: 'checking', uptimeSeconds: null });
    expect(systemState({ ok: true, body: { data: { status: 'ok', uptimeSeconds: 90 } } }, { ok: false, body: {} })).toEqual({ api: 'up', database: 'down', uptimeSeconds: 90 });
    expect(formatUptime(90)).toBe('1m');
    expect(formatUptime(3 * 86400 + 4 * 3600)).toBe('3d 4h');
    expect(formatUptime(null)).toBe('—');
  });
  it('gates astrologer booking actions', () => {
    const now = Date.parse('2026-12-17T00:00:00Z');
    const b = { status: 'CONFIRMED', startsAt: '2026-12-18T10:00:00Z', proposal: null };
    expect(astroBookingActions(b, now)).toEqual({ propose: true, cancel: true });
    expect(astroBookingActions({ ...b, proposal: {} }, now).propose).toBe(false);
    expect(astroBookingActions({ ...b, startsAt: '2026-12-16T10:00:00Z' }, now)).toEqual({ propose: false, cancel: false });
    expect(astroBookingActions({ ...b, status: 'COMPLETED' }, now).cancel).toBe(false);
  });
});

describe('formatBytes / jobsSummary', () => {
  it('formats bytes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(null)).toBe('—');
  });
  it('sums failures across queues', () => {
    const s = jobsSummary({ outbox: { byStatus: { FAILED: 2, PENDING: 1 } }, aiJobs: { byStatus: { FAILED: 1, PROCESSING: 3 } } });
    expect(s.failed).toBe(3);
    expect(s.queues[1].pending).toBe(3);
    expect(s.queues[2].failed).toBe(0);
  });
});

import { checkPdf, validateService, MAX_ATTACHMENT_BYTES } from './staffOps.js';
describe('services and attachments', () => {
  it('validates services', () => {
    expect(validateService({ name: ' Career ', description: '', durationMinutes: '45', price: '1,500' }).payload)
      .toEqual({ name: 'Career', description: null, durationMinutes: 45, pricePaise: 150000 });
    const bad = validateService({ name: '', durationMinutes: '10', price: '0' });
    expect(Object.keys(bad.errors).sort()).toEqual(['durationMinutes', 'name', 'price']);
    expect(validateService({ name: 'x'.repeat(81), durationMinutes: 30, price: '1' }).errors.name).toBeTruthy();
  });
  it('checks pdfs', () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
    expect(checkPdf(100, pdf)).toBeNull();
    expect(checkPdf(0, pdf)).toBeTruthy();
    expect(checkPdf(MAX_ATTACHMENT_BYTES + 1, pdf)).toMatch(/10 MB/);
    expect(checkPdf(100, new Uint8Array([1, 2, 3, 4, 5]))).toMatch(/not a PDF/);
  });
});
