// Real PostgreSQL: readiness against a live database and an unreachable one.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createDatabase } from '../../src/database/pool.js';
import { createApp } from '../../src/app.js';
import { needsDb, silentLogger, testConfig, TEST_DATABASE_URL } from '../helpers.js';

describe('database readiness (real PostgreSQL)', needsDb, () => {
  const db = TEST_DATABASE_URL ? createDatabase({ url: TEST_DATABASE_URL, logger: silentLogger() }) : null;
  after(async () => db?.close());

  it('pings the test database', async () => {
    await db.ping();
  });

  it('GET /ready returns 200 against the real database', async () => {
    const app = createApp({ config: testConfig(), logger: silentLogger(), db });
    await request(app).get('/ready').expect(200);
  });
});

describe('database readiness (unreachable)', () => {
  it('GET /ready returns 503 when nothing listens on the port', async () => {
    const db = createDatabase({ url: 'postgresql://nobody@127.0.0.1:1/none', connectTimeoutMs: 500, logger: silentLogger() });
    try {
      const app = createApp({ config: testConfig(), logger: silentLogger(), db });
      const res = await request(app).get('/ready').expect(503);
      assert.equal(res.body.error.code, 'NOT_READY');
    } finally {
      await db.close();
    }
  });
});
