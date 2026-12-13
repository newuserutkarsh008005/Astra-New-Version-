// Transaction-scoped PostgreSQL advisory locks (ADR 0005, amendment of 2026-12-14).
//
// Concurrent INSERTs checked by the same exclusion constraint can deadlock each other: each waits
// for the other's row "while checking exclusion constraint" (SQLSTATE 40P01). Retrying only
// repeats the race, and under load every contender can end in a deadlock or a timeout instead of
// exactly one winner. Every transaction that writes a booking's time range therefore takes this
// lock first, so contenders queue and the constraint check sees committed rows only.
//
// The lock is released automatically at COMMIT or ROLLBACK, so it can never leak.

/**
 * Lock keys. Fixed 64-bit integers: they must never change once released, and never be reused for
 * another purpose. One key covers the single astrologer's schedule (ADR 0004); with more
 * astrologers it would become a per-astrologer key.
 */
export const ADVISORY_LOCK = Object.freeze({
  BOOKING_SCHEDULE: 0x4153_5452_4142_4b31n, // 'ASTRABK1'
});

/**
 * Waits for the transaction-scoped advisory lock `key`. Call it as the first statement of a
 * transaction (`tx` from `withTransaction`), before any read or write it protects.
 *
 * @param {{ $executeRaw: Function }} tx
 * @param {bigint} key  one of ADVISORY_LOCK
 */
export async function lockForTransaction(tx, key) {
  if (typeof key !== 'bigint') throw new TypeError('advisory lock key must be a bigint');
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${key})`;
}
