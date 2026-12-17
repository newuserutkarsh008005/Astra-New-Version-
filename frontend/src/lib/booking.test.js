import { describe, it, expect } from 'vitest';
import { todayIn, addDays, bookingWindow, shiftMonth, monthGrid, openSlotsByDate, refundLines, nextOpenSlot, nextBooking, isLiveHold, canCancel, hasOpenProposal, rescheduleBlock, refundEstimate, splitSessions, isLapsedHold } from './booking.js';

const cfg = { timezone: 'Asia/Kolkata', windowStartDays: 2, windowEndDays: 30 };

describe('dates', () => {
  it('reads today in the astrologer timezone, not UTC', () => {
    expect(todayIn('Asia/Kolkata', new Date('2026-12-17T20:00:00Z'))).toBe('2026-12-18');
  });
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
  it('builds the booking window from config', () => {
    expect(bookingWindow(cfg, new Date('2026-12-17T06:00:00Z'))).toEqual({ today: '2026-12-17', from: '2026-12-19', to: '2027-01-16' });
  });
  it('shifts months across years', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
  });
});

describe('monthGrid', () => {
  it('starts weeks on Monday and pads to whole weeks', () => {
    const g = monthGrid('2026-12'); // 1 Dec 2026 is a Tuesday
    expect(g[0]).toBeNull();
    expect(g[1]).toBe('2026-12-01');
    expect(g.length % 7).toBe(0);
    expect(g.filter(Boolean)).toHaveLength(31);
  });
});

describe('slots', () => {
  const slots = [
    { date: '2026-12-20', startsAt: '2026-12-20T10:30:00Z', available: true },
    { date: '2026-12-20', startsAt: '2026-12-20T05:30:00Z', available: true },
    { date: '2026-12-21', startsAt: '2026-12-21T05:30:00Z', available: false },
  ];
  it('groups only open slots, sorted', () => {
    const m = openSlotsByDate(slots);
    expect([...m.keys()]).toEqual(['2026-12-20']);
    expect(m.get('2026-12-20')[0].startsAt).toBe('2026-12-20T05:30:00Z');
  });
  it('finds the next open slot', () => {
    expect(nextOpenSlot(slots).startsAt).toBe('2026-12-20T05:30:00Z');
    expect(nextOpenSlot([])).toBeNull();
  });
});

describe('refundLines', () => {
  it('describes the server tiers in order', () => {
    expect(refundLines([{ percent: 0, minHours: 0 }, { percent: 100, minHours: 24 }, { percent: 50, minHours: 2 }])).toEqual([
      '100% refund if cancelled 24+ hours before.',
      '50% refund if cancelled 2–24 hours before.',
      'No refund if cancelled less than 2 hours before.',
    ]);
  });
});

describe('bookings', () => {
  const now = Date.parse('2026-12-17T00:00:00Z');
  it('treats expired holds as not live', () => {
    expect(isLiveHold({ status: 'PENDING_PAYMENT', holdExpiresAt: '2026-12-16T23:00:00Z' }, now)).toBe(false);
    expect(isLiveHold({ status: 'PENDING_PAYMENT', holdExpiresAt: '2026-12-17T00:05:00Z' }, now)).toBe(true);
  });
  it('picks the soonest confirmed upcoming booking', () => {
    const b = nextBooking([
      { status: 'CONFIRMED', startsAt: '2026-12-25T05:00:00Z' },
      { status: 'CANCELLED_BY_CUSTOMER', startsAt: '2026-12-19T05:00:00Z' },
      { status: 'CONFIRMED', startsAt: '2026-12-20T05:00:00Z' },
      { status: 'CONFIRMED', startsAt: '2026-12-10T05:00:00Z' },
    ], now);
    expect(b.startsAt).toBe('2026-12-20T05:00:00Z');
  });
});

describe('sessions eligibility', () => {
  const now = Date.parse('2027-01-10T00:00:00Z');
  const at = (h) => new Date(now + h * 3_600_000).toISOString();
  const conf = (o = {}) => ({ status: 'CONFIRMED', startsAt: at(48), endsAt: at(49), rescheduleCount: 0, proposal: null, ...o });

  it('canCancel only for future confirmed', () => {
    expect(canCancel(conf(), now)).toBe(true);
    expect(canCancel(conf({ startsAt: at(-1) }), now)).toBe(false);
    expect(canCancel(conf({ status: 'COMPLETED' }), now)).toBe(false);
  });
  it('hasOpenProposal respects expiry and status', () => {
    expect(hasOpenProposal(conf({ proposal: { startsAt: at(72), expiresAt: at(1) } }), now)).toBe(true);
    expect(hasOpenProposal(conf({ proposal: { startsAt: at(72), expiresAt: at(-1) } }), now)).toBe(false);
    expect(hasOpenProposal(conf({ status: 'CANCELLED_BY_ASTROLOGER', proposal: { startsAt: at(72) } }), now)).toBe(false);
  });
  it('rescheduleBlock follows server order, equal hours allowed', () => {
    expect(rescheduleBlock(conf(), 24, now)).toBeNull();
    expect(rescheduleBlock(conf({ startsAt: at(24) }), 24, now)).toBeNull();
    expect(rescheduleBlock(conf({ startsAt: at(23.9) }), 24, now)).toBe('late');
    expect(rescheduleBlock(conf({ rescheduleCount: 1 }), 24, now)).toBe('limit');
    expect(rescheduleBlock(conf({ proposal: { startsAt: at(72), expiresAt: at(5) } }), 24, now)).toBe('proposal');
    expect(rescheduleBlock(conf({ status: 'EXPIRED' }), 24, now)).toBe('status');
  });
  it('refundEstimate picks largest reached tier', () => {
    const tiers = [{ minHours: 0, percent: 0 }, { minHours: 24, percent: 50 }, { minHours: 72, percent: 100 }];
    expect(refundEstimate(tiers, at(100), now)).toBe(100);
    expect(refundEstimate(tiers, at(72), now)).toBe(100);
    expect(refundEstimate(tiers, at(30), now)).toBe(50);
    expect(refundEstimate(tiers, at(2), now)).toBe(0);
    expect(refundEstimate([], at(2), now)).toBe(0);
  });
  it('splitSessions groups and sorts', () => {
    const list = [
      conf({ id: 'a', startsAt: at(96), endsAt: at(97) }),
      conf({ id: 'b' }),
      { id: 'c', status: 'PENDING_PAYMENT', startsAt: at(50), holdExpiresAt: at(-0.1) },
      { id: 'd', status: 'PENDING_PAYMENT', startsAt: at(60), holdExpiresAt: at(0.1) },
      { id: 'e', status: 'COMPLETED', startsAt: at(-50) },
      conf({ id: 'f', startsAt: at(-3), endsAt: at(-2) }),
      { id: 'g', status: 'AWAITING_COMPLETION', startsAt: at(-1) },
    ];
    const { upcoming, past } = splitSessions(list, now);
    expect(upcoming.map((b) => b.id)).toEqual(['g', 'b', 'd', 'a']);
    expect(past.map((b) => b.id)).toEqual(['c', 'f', 'e']);
    expect(isLapsedHold(list[2], now)).toBe(true);
    expect(isLapsedHold(list[3], now)).toBe(false);
  });
});
