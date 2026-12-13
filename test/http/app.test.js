import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { AppError } from '../../src/core/errors/app-error.js';
import { captureLogger, downDb, okDb, silentLogger, testConfig } from '../helpers.js';

function build({ db = okDb, logger = silentLogger(), extraRoutes, config = testConfig() } = {}) {
  return createApp({ config, logger, db, extraRoutes });
}

describe('GET /health', () => {
  it('returns ok without touching the database', async () => {
    let pinged = false;
    const app = build({ db: { ping: async () => { pinged = true; } } });
    const res = await request(app).get('/health').expect(200);
    assert.equal(res.body.data.status, 'ok');
    assert.equal(typeof res.body.data.uptimeSeconds, 'number');
    assert.equal(pinged, false);
  });

  it('stays healthy when the database is down', async () => {
    await request(build({ db: downDb })).get('/health').expect(200);
  });
});

describe('GET /ready', () => {
  it('returns 200 when the database answers', async () => {
    const res = await request(build()).get('/ready').expect(200);
    assert.deepEqual(res.body.data, { status: 'ready', checks: { database: 'ok' } });
  });

  it('returns 503 with the error envelope when the database is down', async () => {
    const res = await request(build({ db: downDb })).get('/ready').expect(503);
    assert.equal(res.body.error.code, 'NOT_READY');
    assert.deepEqual(res.body.error.details, { checks: { database: 'unavailable' } });
    assert.ok(res.body.error.requestId);
    assert.ok(!JSON.stringify(res.body).includes('ECONNREFUSED'), 'internal error detail leaked');
  });

  it('returns 503 when the database hangs past the timeout', { timeout: 10_000 }, async () => {
    const hanging = { ping: () => new Promise(() => {}) };
    const res = await request(build({ db: hanging })).get('/ready').expect(503);
    assert.equal(res.body.error.code, 'NOT_READY');
  });
});

describe('request id', () => {
  it('generates an id and returns it in the header', async () => {
    const res = await request(build()).get('/health');
    assert.match(res.headers['x-request-id'], /^[0-9a-f-]{36}$/);
  });

  it('propagates a safe caller-supplied id', async () => {
    const res = await request(build()).get('/nope').set('X-Request-Id', 'abc-123.DEF_4');
    assert.equal(res.headers['x-request-id'], 'abc-123.DEF_4');
    assert.equal(res.body.error.requestId, 'abc-123.DEF_4');
  });

  it('replaces an unsafe caller-supplied id', async () => {
    const res = await request(build()).get('/health').set('X-Request-Id', 'bad id <script>');
    assert.notEqual(res.headers['x-request-id'], 'bad id <script>');
    assert.match(res.headers['x-request-id'], /^[0-9a-f-]{36}$/);
  });
});

describe('error envelope', () => {
  it('returns 404 ROUTE_NOT_FOUND for unknown routes, including under /api/v1', async () => {
    for (const path of ['/does-not-exist', '/api/v1/unknown']) {
      const res = await request(build()).get(path).expect(404);
      assert.equal(res.body.error.code, 'ROUTE_NOT_FOUND');
      assert.ok(res.body.error.requestId);
    }
  });

  it('returns 400 INVALID_JSON for malformed bodies', async () => {
    const res = await request(build())
      .post('/api/v1/anything')
      .set('Content-Type', 'application/json')
      .send('{"broken":')
      .expect(400);
    assert.equal(res.body.error.code, 'INVALID_JSON');
  });

  it('returns 413 PAYLOAD_TOO_LARGE above the body limit', async () => {
    const res = await request(build())
      .post('/api/v1/anything')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ blob: 'x'.repeat(200 * 1024) }))
      .expect(413);
    assert.equal(res.body.error.code, 'PAYLOAD_TOO_LARGE');
  });

  it('maps AppError to its status, code and details', async () => {
    const app = build({
      extraRoutes: (a) =>
        a.get('/boom-known', () => {
          throw new AppError({ statusCode: 409, code: 'SLOT_TAKEN', message: 'Slot taken', details: { slotId: 's1' } });
        }),
    });
    const res = await request(app).get('/boom-known').expect(409);
    assert.equal(res.body.error.code, 'SLOT_TAKEN');
    assert.equal(res.body.error.message, 'Slot taken');
    assert.deepEqual(res.body.error.details, { slotId: 's1' });
  });

  it('hides unexpected errors behind a generic 500 and logs them, including async throws', async () => {
    const { logger, lines } = captureLogger('error');
    const app = build({
      logger,
      extraRoutes: (a) =>
        a.get('/boom-async', async () => {
          throw new Error('db password=hunter2 leaked in message');
        }),
    });
    const res = await request(app).get('/boom-async').expect(500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    assert.equal(res.body.error.message, 'An unexpected error occurred');
    assert.ok(!JSON.stringify(res.body).includes('hunter2'));
    assert.ok(!('stack' in res.body.error));
    assert.ok(lines.some((l) => l.msg === 'unhandled error'));
  });
});

describe('security headers and CORS', () => {
  it('sets helmet headers and hides x-powered-by', async () => {
    const res = await request(build()).get('/health');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.ok(res.headers['content-security-policy']);
    assert.equal(res.headers['x-powered-by'], undefined);
  });

  it('allows configured origins with credentials', async () => {
    const res = await request(build()).get('/health').set('Origin', 'http://localhost:5173');
    assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:5173');
    assert.equal(res.headers['access-control-allow-credentials'], 'true');
  });

  it('does not grant CORS to other origins', async () => {
    const res = await request(build()).get('/health').set('Origin', 'https://evil.example.com');
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });

  it('answers preflight requests for allowed origins', async () => {
    const res = await request(build())
      .options('/api/v1/anything')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST');
    assert.equal(res.status, 204);
    assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:5173');
  });
});

describe('request logging', () => {
  it('logs method, url, status and request id but never headers', async () => {
    const { logger, lines } = captureLogger('info');
    await request(build({ logger })).get('/api/v1/x').set('Authorization', 'Bearer top-secret');
    const completed = lines.find((l) => l.res?.statusCode === 404);
    assert.ok(completed, 'request completion was logged');
    assert.equal(completed.req.method, 'GET');
    assert.ok(completed.req.id);
    assert.ok(!JSON.stringify(lines).includes('top-secret'));
  });
});
