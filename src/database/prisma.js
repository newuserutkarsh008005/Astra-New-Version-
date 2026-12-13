// Prisma Client factory and transaction helper (ADR 0007).
// The client is generated into src/generated/prisma (gitignored) by `prisma generate`, which runs
// on `npm install` (postinstall). It talks to PostgreSQL through the pg driver adapter.
import { PrismaPg } from '@prisma/adapter-pg';
import generated from '../generated/prisma/index.js';
import { isRetryableTransactionError } from './errors.js';

const { PrismaClient, Prisma } = generated;
export { Prisma };

/**
 * @param {object} options
 * @param {string} options.url  runtime (pooled) connection string
 * @param {number} [options.poolMax]
 * @param {number} [options.statementTimeoutMs]
 * @param {number} [options.connectTimeoutMs]
 */
export function createPrisma({ url, poolMax = 5, statementTimeoutMs = 10_000, connectTimeoutMs = 5_000 }) {
  const adapter = new PrismaPg({
    connectionString: url,
    max: poolMax,
    connectionTimeoutMillis: connectTimeoutMs,
    idleTimeoutMillis: 30_000,
    statement_timeout: statementTimeoutMs,
  });
  return new PrismaClient({ adapter });
}

const DEFAULT_TX = Object.freeze({ maxWaitMs: 2_000, timeoutMs: 5_000, retries: 2 });

/**
 * Runs `fn(tx)` in an interactive transaction. Keep it short and never call an external service
 * inside it (CLAUDE.md). Serialization failures and deadlocks are retried a bounded number of
 * times; every other error propagates unchanged.
 *
 * @template T
 * @param {import('../generated/prisma/index.js').PrismaClient} prisma
 * @param {(tx: any) => Promise<T>} fn
 * @param {{ isolationLevel?: string, maxWaitMs?: number, timeoutMs?: number, retries?: number }} [options]
 * @returns {Promise<T>}
 */
export async function withTransaction(prisma, fn, options = {}) {
  const { isolationLevel, maxWaitMs, timeoutMs, retries } = { ...DEFAULT_TX, ...options };
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(fn, { isolationLevel, maxWait: maxWaitMs, timeout: timeoutMs });
    } catch (err) {
      if (attempt >= retries || !isRetryableTransactionError(err)) throw err;
    }
  }
}
