// Pure booking rules: the state machine, refund tiers and proposal expiry (D-20, D-21, BUSINESS-WORKFLOWS §5–7).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TRANSITIONS, canTransition, refundFor, proposalExpiry } from '../../../src/modules/bookings/index.js';
import { assertTransition, hoursUntil } from '../../../src/modules/bookings/policy.js';

const HOUR = 60 * 60 * 1000;
const policy = {
  tiers: [
    { minHours: 0, percent: 0 },
    { minHours: 24, percent: 100 },
    { minHours: 2, percent: 50 },
  ],
};
const startsAt = new Date('2030-01-15T08:30:00Z');
const before = (hours) => new Date(startsAt.getTime() - hours * HOUR);

describe('booking state machine', () => {
  it('covers every booking status, and terminal states allow nothing', () => {
    assert.equal(Object.keys(TRANSITIONS).length, 12);
    for (const terminal of ['COMPLETED', 'EXPIRED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_ASTROLOGER', 'CANCELLED_BY_ADMIN']) {
      assert.deepEqual(TRANSITIONS[terminal], []);
    }
  });

  it('allows the Phase 5 transitions and refuses the rest', () => {
    assert.ok(canTransition('PENDING_PAYMENT', 'EXPIRED'));
    assert.ok(canTransition('PENDING_PAYMENT', 'CONFIRMED'));
    assert.ok(canTransition('CONFIRMED', 'CANCELLED_BY_CUSTOMER'));
    assert.ok(canTransition('CONFIRMED', 'CANCELLED_BY_ASTROLOGER'));
    assert.ok(!canTransition('PENDING_PAYMENT', 'CANCELLED_BY_CUSTOMER'));
    assert.ok(!canTransition('EXPIRED', 'CONFIRMED'));
    assert.ok(!canTransition('UNKNOWN', 'CONFIRMED'));
  });

  it('assertTransition throws a 409 INVALID_STATUS_TRANSITION', () => {
    assert.doesNotThrow(() => assertTransition('CONFIRMED', 'CANCELLED_BY_ADMIN'));
    assert.throws(
      () => assertTransition('COMPLETED', 'CANCELLED_BY_CUSTOMER'),
      (err) => err.statusCode === 409 && err.code === 'INVALID_STATUS_TRANSITION' && err.details.from === 'COMPLETED',
    );
  });
});

describe('refund tiers', () => {
  const customer = (hours) => refundFor({ actor: 'CUSTOMER', policy, startsAt, at: before(hours) }).percent;

  it('gives a customer 100 % at 24 h or more, 50 % from 2 h, 0 % below 2 h', () => {
    assert.equal(customer(48), 100);
    assert.equal(customer(24), 100);
    assert.equal(customer(23.9), 50);
    assert.equal(customer(2), 50);
    assert.equal(customer(1.9), 0);
    assert.equal(customer(0), 0);
    assert.equal(customer(-1), 0);
  });

  it('always refunds astrologer and admin cancellations in full', () => {
    for (const actor of ['ASTROLOGER', 'ADMIN', 'SYSTEM']) {
      assert.equal(refundFor({ actor, policy, startsAt, at: before(0.5) }).percent, 100);
    }
  });

  it('reports hours before the start', () => {
    assert.equal(refundFor({ actor: 'CUSTOMER', policy, startsAt, at: before(5) }).hoursBefore, 5);
    assert.equal(hoursUntil(startsAt, before(3)), 3);
  });
});

describe('proposal expiry', () => {
  it('is 24 h from now when the start is far away', () => {
    const at = before(100);
    assert.equal(proposalExpiry(startsAt, at).getTime(), at.getTime() + 24 * HOUR);
  });

  it('is 24 h before the start when that comes first', () => {
    assert.equal(proposalExpiry(startsAt, before(30)).getTime(), before(24).getTime());
  });
});
