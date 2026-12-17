import { describe, expect, it } from 'vitest';
import { markReadLocal, notifLink, unreadCount, validateReason, validateReview } from './postSession.js';

describe('post-session helpers', () => {
  const list = [{ id: 'a', readAt: null, data: { bookingId: 'b1' } }, { id: 'b', readAt: '2026-01-01' }, { id: 'c', readAt: null }];
  it('counts unread', () => { expect(unreadCount(list)).toBe(2); expect(unreadCount(undefined)).toBe(0); });
  it('marks read locally without mutating (rollback keeps the original)', () => {
    const next = markReadLocal(list, 'a', 'T');
    expect(next[0].readAt).toBe('T'); expect(list[0].readAt).toBeNull(); expect(unreadCount(next)).toBe(1);
    expect(markReadLocal(list, 'b', 'T')[1].readAt).toBe('2026-01-01');
  });
  it('links to the booking when present', () => { expect(notifLink(list[0])).toBe('/sessions/b1'); expect(notifLink(list[2])).toBeNull(); });
  it('validates reviews', () => {
    expect(validateReview({ rating: 0 }).ok).toBe(false);
    expect(validateReview({ rating: 4.5 }).ok).toBe(false);
    expect(validateReview({ rating: 5, comment: '  ' }).body).toEqual({ rating: 5 });
    expect(validateReview({ rating: 3, comment: ' ok ' }).body).toEqual({ rating: 3, comment: 'ok' });
    expect(validateReview({ rating: 3, comment: 'x'.repeat(2001) }).errors.comment).toBeTruthy();
  });
  it('validates report reasons', () => {
    expect(validateReason('  ').ok).toBe(false);
    expect(validateReason('x'.repeat(501)).ok).toBe(false);
    expect(validateReason(' spam ').body).toEqual({ reason: 'spam' });
  });
});
