import { describe, expect, it } from 'vitest';
import { canEnd, canStart, captureOpen, captureOrigin, groupSessions, latestReport, makeSegments, reportActions, validateReport } from './studio.js';

const T = Date.parse('2026-12-17T10:00:00Z');
const iso = (m) => new Date(T + m * 60_000).toISOString();
const c = (o = {}) => ({ id: 'c1', bookingId: 'b1', status: 'SCHEDULED', startsAt: iso(0), endsAt: iso(60), ...o });

describe('canStart / canEnd', () => {
  it('opens 10 minutes early and closes at the end', () => {
    expect(canStart(c(), T - 11 * 60_000)).toBe(false);
    expect(canStart(c(), T - 10 * 60_000)).toBe(true);
    expect(canStart(c(), T + 60 * 60_000)).toBe(false);
    expect(canStart(c({ status: 'IN_PROGRESS' }), T)).toBe(false);
  });
  it('ends only in progress', () => {
    expect(canEnd(c({ status: 'IN_PROGRESS' }))).toBe(true);
    expect(canEnd(c())).toBe(false);
  });
});

describe('captureOpen', () => {
  it('matches the server window', () => {
    expect(captureOpen(c(), T - 5 * 60_000)).toBe(true);
    expect(captureOpen(c(), T - 6 * 60_000)).toBe(false);
    expect(captureOpen(c(), T + 75 * 60_000)).toBe(true);
    expect(captureOpen(c(), T + 76 * 60_000)).toBe(false);
  });
});

describe('makeSegments', () => {
  const origin = captureOrigin(iso(0));
  it('builds non-negative offsets and time-based sequences', () => {
    const [s] = makeSegments({ text: '  hello   there ', startAt: T, endAt: T + 1500, origin });
    expect(s).toEqual({ sequence: 3000, startMs: 300_000, endMs: 301_500, text: 'hello there' });
  });
  it('splits long text and avoids collisions', () => {
    const used = new Set([3000]);
    const out = makeSegments({ text: 'a'.repeat(4500), startAt: T, endAt: T, origin, used });
    expect(out.map((x) => x.sequence)).toEqual([3001, 3002, 3003]);
    expect(out.every((x) => x.text.length <= 2000)).toBe(true);
  });
  it('drops empty text', () => {
    expect(makeSegments({ text: '  ', startAt: T, endAt: T, origin })).toEqual([]);
  });
});

describe('groupSessions', () => {
  it('joins and splits by time', () => {
    const bookings = [
      { id: 'b1', status: 'CONFIRMED', startsAt: iso(0), endsAt: iso(60) },
      { id: 'b2', status: 'CONFIRMED', startsAt: iso(600), endsAt: iso(660) },
      { id: 'b3', status: 'COMPLETED', startsAt: iso(-600), endsAt: iso(-540) },
      { id: 'b4', status: 'PENDING_PAYMENT', startsAt: iso(30), endsAt: iso(90) },
    ];
    const g = groupSessions(bookings, [c()], T);
    expect(g.live.map((r) => r.booking.id)).toEqual(['b1']);
    expect(g.live[0].consultation.id).toBe('c1');
    expect(g.upcoming.map((r) => r.booking.id)).toEqual(['b2']);
    expect(g.past.map((r) => r.booking.id)).toEqual(['b3']);
  });
});

describe('reports', () => {
  it('validates', () => {
    expect(validateReport({ summary: ' ' }).ok).toBe(false);
    expect(validateReport({ summary: 'x', recommendations: 'r'.repeat(20_001) }).errors.recommendations).toBeTruthy();
    expect(validateReport({ summary: ' x ' }).body).toEqual({ summary: 'x', recommendations: '' });
  });
  it('maps actions per state', () => {
    expect(reportActions({ status: 'DRAFT' })).toMatchObject({ edit: true, approve: true, release: false });
    expect(reportActions({ status: 'APPROVED' }).release).toBe(true);
    expect(reportActions({ status: 'RELEASED', hasPdf: true }).download).toBe(true);
  });
  it('finds the latest version', () => {
    expect(latestReport([{ version: 1 }, { version: 3 }, { version: 2 }]).version).toBe(3);
    expect(latestReport([])).toBeNull();
  });
});
