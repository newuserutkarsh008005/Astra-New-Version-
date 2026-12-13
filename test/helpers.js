// Shared test helpers. Tests never load .env and never call live third-party services.
import { Writable } from 'node:stream';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/config/logger.js';

// Real PostgreSQL for persistence tests (docs/testing.md). Tests that need it skip with a reason
// when it is not configured, and the skip shows in the test report.
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
export const needsDb = TEST_DATABASE_URL ? {} : { skip: 'TEST_DATABASE_URL is not set' };

export function testConfig(overrides = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    FRONTEND_ORIGIN: 'http://localhost:5173',
    DATABASE_URL: TEST_DATABASE_URL ?? 'postgresql://unused@localhost:1/unused',
    ...overrides,
  });
}

/** A logger whose JSON lines are captured in memory. */
export function captureLogger(level = 'info') {
  const lines = [];
  const destination = new Writable({
    write(chunk, _enc, cb) {
      lines.push(...chunk.toString().split('\n').filter(Boolean).map((l) => JSON.parse(l)));
      cb();
    },
  });
  return { logger: createLogger({ level, destination }), lines };
}

export const silentLogger = () => createLogger({ level: 'silent' });

export const okDb = { ping: async () => {} };
export const downDb = {
  ping: async () => {
    throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
  },
};
