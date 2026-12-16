// Pure booking rules: the status state machine, refund tiers and proposal expiry
// (BUSINESS-WORKFLOWS §5–7, D-20, D-21, D-27). No I/O here, so every rule is unit-testable.
import { conflict } from '../../core/errors/app-error.js';

const HOUR_MS = 60 * 60 * 1000;

/** Allowed transitions. Phase 5 drives the first two rows; later phases use the rest. */
export const TRANSITIONS = Object.freeze({
  PENDING_PAYMENT: ['CONFIRMED', 'EXPIRED', 'CANCELLED_BY_ADMIN'],
  CONFIRMED: ['CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_ASTROLOGER', 'CANCELLED_BY_ADMIN', 'AWAITING_COMPLETION'],
  AWAITING_COMPLETION: ['COMPLETED', 'NO_SHOW_REPORTED'],
  NO_SHOW_REPORTED: ['NO_SHOW_CUSTOMER', 'NO_SHOW_ASTROLOGER', 'DISPUTED', 'COMPLETED'],
  DISPUTED: ['NO_SHOW_CUSTOMER', 'NO_SHOW_ASTROLOGER', 'COMPLETED'],
  COMPLETED: [],
  NO_SHOW_CUSTOMER: [],
  NO_SHOW_ASTROLOGER: [],
  EXPIRED: [],
  CANCELLED_BY_CUSTOMER: [],
  CANCELLED_BY_ASTROLOGER: [],
  CANCELLED_BY_ADMIN: [],
});

export function canTransition(from, to) {
  return (TRANSITIONS[from] ?? []).includes(to);
}

export function invalidTransition(from, to) {
  return conflict('INVALID_STATUS_TRANSITION', `A ${from} booking cannot become ${to}`, { from, to });
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) throw invalidTransition(from, to);
}

/**
 * Refund percentage for a cancellation (BUSINESS-WORKFLOWS §6). Astrologer and admin cancellations,
 * and declined or expired proposals, refund 100 %. A customer gets the tier with the largest
 * `minHours` that is not above the hours left before the start; a 0-hour tier always exists.
 */
export function refundFor({ actor, policy, startsAt, at }) {
  const hoursBefore = Math.max(0, (startsAt.getTime() - at.getTime()) / HOUR_MS);
  if (actor !== 'CUSTOMER') return { percent: 100, minHours: null, hoursBefore };
  const tier = [...policy.tiers]
    .sort((a, b) => b.minHours - a.minHours)
    .find((t) => t.minHours <= hoursBefore) ?? { minHours: 0, percent: 0 };
  return { percent: tier.percent, minHours: tier.minHours, hoursBefore };
}

/** Proposal expiry: 24 h before the original start or 24 h from now, whichever is earlier (D-21). */
export function proposalExpiry(startsAt, at) {
  return new Date(Math.min(startsAt.getTime() - 24 * HOUR_MS, at.getTime() + 24 * HOUR_MS));
}

export function hoursUntil(startsAt, at) {
  return (startsAt.getTime() - at.getTime()) / HOUR_MS;
}
