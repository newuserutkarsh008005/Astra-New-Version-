// Database error classification. Prisma (through the pg driver adapter) and raw `pg` report
// constraint violations differently; this reduces both to { sqlState, constraint }.
//
// Prisma errors carry the failing row in `meta` (the PostgreSQL DETAIL), which can hold personal
// data. Nothing here copies `meta`, the message or the detail into a client response or a log:
// only the SQLSTATE, the Prisma code and the constraint name survive.
import { AppError } from '../core/errors/app-error.js';

export const SQLSTATE = Object.freeze({
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  NOT_NULL_VIOLATION: '23502',
  CHECK_VIOLATION: '23514',
  EXCLUSION_VIOLATION: '23P01',
  SERIALIZATION_FAILURE: '40001',
  DEADLOCK_DETECTED: '40P01',
  OBJECT_NOT_IN_PREREQUISITE_STATE: '55000',
});

const PRISMA_CODE_TO_SQLSTATE = Object.freeze({
  P2002: SQLSTATE.UNIQUE_VIOLATION,
  P2003: SQLSTATE.FOREIGN_KEY_VIOLATION,
  P2011: SQLSTATE.NOT_NULL_VIOLATION,
  P2034: SQLSTATE.SERIALIZATION_FAILURE,
});

const CONSTRAINT_IN_MESSAGE = /constraint "([^"]+)"/;

/** True for errors produced by Prisma Client. */
export const isPrismaError = (err) => typeof err?.name === 'string' && err.name.startsWith('PrismaClient');

/**
 * @returns {{ sqlState?: string, constraint?: string, prismaCode?: string } | null}
 *   null when the error did not come from the database layer.
 */
export function classifyDbError(err) {
  if (!err || typeof err !== 'object') return null;

  if (isPrismaError(err)) {
    const cause = err.meta?.driverAdapterError?.cause ?? {};
    const raw = cause.originalCode ?? cause.code ?? PRISMA_CODE_TO_SQLSTATE[err.code];
    // PostgreSQL 18 reports ON DELETE RESTRICT as restrict_violation (23001); treat it as an FK violation.
    const sqlState = raw === '23001' ? SQLSTATE.FOREIGN_KEY_VIOLATION : raw;
    const constraint =
      cause.constraint?.index ??
      (Array.isArray(err.meta?.target) ? undefined : err.meta?.target) ??
      cause.originalMessage?.match(CONSTRAINT_IN_MESSAGE)?.[1];
    return { sqlState, constraint, prismaCode: err.code };
  }

  // node-postgres DatabaseError: a five-character SQLSTATE in `code`.
  if (typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code) && 'severity' in err) {
    return { sqlState: err.code, constraint: err.constraint ?? err.message?.match(CONSTRAINT_IN_MESSAGE)?.[1] };
  }
  return null;
}

/** Serialization failures and deadlocks: the whole transaction may be retried. */
export function isRetryableTransactionError(err) {
  const info = classifyDbError(err);
  return info?.sqlState === SQLSTATE.SERIALIZATION_FAILURE || info?.sqlState === SQLSTATE.DEADLOCK_DETECTED;
}

/**
 * Converts a database error into a domain error.
 *
 * @param {unknown} err
 * @param {Record<string, () => AppError>} [byConstraint]  service-specific mapping by constraint
 *   name, e.g. { booking_no_overlap: () => conflict('SLOT_UNAVAILABLE', ...) }
 * @returns {AppError | null}  null when `err` is not a recognised constraint violation
 */
export function toDomainError(err, byConstraint = {}) {
  const info = classifyDbError(err);
  if (!info) return null;
  const specific = info.constraint && byConstraint[info.constraint];
  if (specific) return specific();

  const make = (statusCode, code, message) =>
    new AppError({ statusCode, code, message, details: info.constraint ? { constraint: info.constraint } : undefined });

  switch (info.sqlState) {
    case SQLSTATE.EXCLUSION_VIOLATION:
      return make(409, 'SLOT_UNAVAILABLE', 'The requested time slot is no longer available');
    case SQLSTATE.UNIQUE_VIOLATION:
      return make(409, 'ALREADY_EXISTS', 'A conflicting record already exists');
    case SQLSTATE.CHECK_VIOLATION:
      return make(409, 'INVARIANT_VIOLATION', 'The change would break a data rule');
    case SQLSTATE.FOREIGN_KEY_VIOLATION:
      return make(409, 'REFERENCE_CONFLICT', 'A referenced record is missing or still in use');
    case SQLSTATE.OBJECT_NOT_IN_PREREQUISITE_STATE:
      return make(409, 'INVARIANT_VIOLATION', 'The record cannot be changed');
    case SQLSTATE.SERIALIZATION_FAILURE:
    case SQLSTATE.DEADLOCK_DETECTED:
      return make(503, 'CONCURRENT_UPDATE', 'The request conflicted with another update; retry it');
    default:
      return null;
  }
}

/** A log-safe description of any database error (no message, meta or detail). */
export function describeDbError(err) {
  const info = classifyDbError(err);
  return info ? { name: err.name, ...info } : null;
}
