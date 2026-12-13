// Database error classification: pure unit tests (no database).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyDbError, toDomainError, describeDbError, isRetryableTransactionError } from '../../src/database/errors.js';
import { AppError, conflict } from '../../src/core/errors/app-error.js';

function prismaError(code, cause, meta = {}) {
  const err = new Error('prisma failure');
  err.name = 'PrismaClientKnownRequestError';
  err.code = code;
  err.meta = { ...meta, driverAdapterError: { cause } };
  return err;
}
function pgError(code, constraint) {
  return Object.assign(new Error(`violates constraint "${constraint}"`), { code, constraint, severity: 'ERROR' });
}
const PII = 'Failing row contains (Jane Example, jane@example.test, 1990-01-01)';

describe('classifyDbError', () => {
  it('reads SQLSTATE and constraint from a Prisma unique violation', () => {
    const err = prismaError('P2002', { originalCode: '23505', constraint: { index: 'users_email_key' } });
    assert.deepEqual(classifyDbError(err), { sqlState: '23505', constraint: 'users_email_key', prismaCode: 'P2002' });
  });

  it('reads the constraint name from the message of a CHECK violation', () => {
    const err = prismaError('P2039', {
      originalCode: '23514',
      originalMessage: 'new row for relation "users" violates check constraint "users_email_lowercase"',
      detail: PII,
    });
    assert.equal(classifyDbError(err).constraint, 'users_email_lowercase');
    assert.equal(classifyDbError(err).sqlState, '23514');
  });

  it('falls back to the Prisma code when the adapter gives no SQLSTATE', () => {
    const err = prismaError('P2034', {});
    assert.equal(classifyDbError(err).sqlState, '40001');
    assert.equal(isRetryableTransactionError(err), true);
  });

  it('reads raw node-postgres errors', () => {
    assert.deepEqual(classifyDbError(pgError('23P01', 'booking_no_overlap')), {
      sqlState: '23P01',
      constraint: 'booking_no_overlap',
    });
  });

  it('returns null for errors that are not from the database', () => {
    assert.equal(classifyDbError(new Error('boom')), null);
    assert.equal(classifyDbError(Object.assign(new Error('x'), { code: 'ECONNREFUSED' })), null);
    assert.equal(classifyDbError(undefined), null);
  });
});

describe('toDomainError', () => {
  it('maps an exclusion violation to SLOT_UNAVAILABLE (409)', () => {
    const e = toDomainError(pgError('23P01', 'booking_no_overlap'));
    assert.ok(e instanceof AppError);
    assert.equal(e.statusCode, 409);
    assert.equal(e.code, 'SLOT_UNAVAILABLE');
  });

  it('maps unique, check, foreign-key and append-only violations to 409s', () => {
    assert.equal(toDomainError(pgError('23505', 'x')).code, 'ALREADY_EXISTS');
    assert.equal(toDomainError(pgError('23514', 'x')).code, 'INVARIANT_VIOLATION');
    assert.equal(toDomainError(pgError('23503', 'x')).code, 'REFERENCE_CONFLICT');
    assert.equal(toDomainError(pgError('55000', 'x')).statusCode, 409);
  });

  it('prefers a service-specific mapping by constraint name', () => {
    const e = toDomainError(pgError('23514', 'credit_balances_nonneg'), {
      credit_balances_nonneg: () => conflict('INSUFFICIENT_CREDITS', 'No session credits left'),
    });
    assert.equal(e.code, 'INSUFFICIENT_CREDITS');
  });

  it('returns null for unmapped database errors and non-database errors', () => {
    assert.equal(toDomainError(pgError('22P02', undefined)), null);
    assert.equal(toDomainError(new Error('boom')), null);
  });

  it('never copies the row detail, message or meta into the domain error', () => {
    const err = prismaError('P2039', {
      originalCode: '23514',
      originalMessage: 'violates check constraint "users_email_lowercase"',
      detail: PII,
    });
    const e = toDomainError(err);
    const text = JSON.stringify({ e, details: e.details, message: e.message, cause: e.cause });
    assert.ok(!text.includes('jane'), 'personal data leaked');
    assert.equal(e.cause, undefined);
    assert.deepEqual(e.details, { constraint: 'users_email_lowercase' });
    assert.ok(!JSON.stringify(describeDbError(err)).includes('jane'));
  });
});
