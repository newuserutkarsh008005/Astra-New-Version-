// Low-level PostgreSQL pool used for readiness checks. Prisma arrives in Phase 2 and will share the
// same database through its own driver adapter; this pool stays deliberately small (Neon free tier).
import pg from 'pg';

export function createDatabase({ url, poolMax = 5, statementTimeoutMs = 2000, connectTimeoutMs = 2000, logger }) {
  const pool = new pg.Pool({
    connectionString: url,
    max: poolMax,
    connectionTimeoutMillis: connectTimeoutMs,
    idleTimeoutMillis: 30_000,
    query_timeout: statementTimeoutMs,
    allowExitOnIdle: false,
  });

  // An idle client losing its connection must not crash the process; the next checkout reconnects.
  pool.on('error', (err) => logger?.warn({ err: { message: err.message, code: err.code } }, 'idle db client error'));

  return {
    pool,
    /** Resolves when the database answers a trivial query; rejects otherwise. */
    async ping() {
      await pool.query('SELECT 1');
    },
    async close() {
      await pool.end();
    },
  };
}
