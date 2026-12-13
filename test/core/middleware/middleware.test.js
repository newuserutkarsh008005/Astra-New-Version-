// Unit tests for the Phase 3 middleware (rate limit, role check, validation) and role resolution.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { rateLimit } from '../../../src/core/middleware/rate-limit.js';
import { requireRole } from '../../../src/core/middleware/require-role.js';
import { validateBody, validateParams, parseOrThrow } from '../../../src/core/http/validate.js';
import { errorHandler } from '../../../src/core/middleware/error-handler.js';
import { requestId } from '../../../src/core/middleware/request-id.js';
import { primaryRole, resolveRoles, ROLES } from '../../../src/modules/users/index.js';
import { silentLogger, captureLogger } from '../../helpers.js';
import { AppError } from '../../../src/core/errors/app-error.js';

function appWith(...middleware) {
  const app = express();
  app.use(requestId());
  app.use(express.json());
  app.post('/t{/:id}', ...middleware, (req, res) => res.json({ body: req.body, params: req.validParams ?? null }));
  app.get('/t', ...middleware, (_req, res) => res.json({ ok: true }));
  app.use(errorHandler({ logger: silentLogger() }));
  return app;
}

describe('rateLimit', () => {
  it('allows up to the limit, then answers 429 RATE_LIMITED with Retry-After', async () => {
    let t = 1_000_000;
    const limiter = rateLimit({ name: 'test', limit: 2, windowMs: 60_000, now: () => t });
    const app = appWith(limiter);

    const first = await request(app).get('/t');
    assert.equal(first.status, 200);
    assert.equal(first.headers['ratelimit-limit'], '2');
    assert.equal(first.headers['ratelimit-remaining'], '1');
    assert.equal(first.headers['ratelimit-reset'], '60');
    assert.equal((await request(app).get('/t')).status, 200);

    const blocked = await request(app).get('/t');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error.code, 'RATE_LIMITED');
    assert.deepEqual(blocked.body.error.details, { limiter: 'test' });
    assert.equal(blocked.headers['retry-after'], '60');
    assert.equal(blocked.headers['ratelimit-remaining'], '0');

    t += 60_000; // the window ends
    assert.equal((await request(app).get('/t')).status, 200);
  });

  it('counts each key separately and reset() clears the counters', async () => {
    let who = 'a';
    const limiter = rateLimit({ name: 'test', limit: 1, windowMs: 60_000, key: () => who });
    const app = appWith(limiter);
    assert.equal((await request(app).get('/t')).status, 200);
    assert.equal((await request(app).get('/t')).status, 429);
    who = 'b';
    assert.equal((await request(app).get('/t')).status, 200);
    who = 'a';
    limiter.reset();
    assert.equal((await request(app).get('/t')).status, 200);
  });

  it('stays within maxKeys by evicting the oldest key', async () => {
    let n = 0;
    const limiter = rateLimit({ name: 'test', limit: 1, windowMs: 60_000, key: () => `k${n}`, maxKeys: 2 });
    const app = appWith(limiter);
    for (n = 0; n < 3; n += 1) assert.equal((await request(app).get('/t')).status, 200);
    n = 0; // k0 was evicted, so it starts a fresh window
    assert.equal((await request(app).get('/t')).status, 200);
  });
});

describe('requireRole', () => {
  const withPrincipal = (principal) => (req, _res, next) => {
    req.principal = principal;
    next();
  };

  it('throws when given no roles', () => {
    assert.throws(() => requireRole(), /at least one role/);
  });

  it('answers 401 without a principal', async () => {
    const res = await request(appWith(requireRole(ROLES.ADMIN))).get('/t');
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHORIZED');
  });

  it('answers 403 for a principal without the role', async () => {
    const app = appWith(withPrincipal({ userId: 'u', roles: [ROLES.CUSTOMER] }), requireRole(ROLES.ADMIN));
    const res = await request(app).get('/t');
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  it('passes when the principal holds any of the roles', async () => {
    const app = appWith(withPrincipal({ userId: 'u', roles: [ROLES.ASTROLOGER] }), requireRole(ROLES.ADMIN, ROLES.ASTROLOGER));
    assert.equal((await request(app).get('/t')).status, 200);
  });
});

describe('validation helpers', () => {
  const schema = z.strictObject({ name: z.string().min(2) });

  it('parseOrThrow returns parsed data or a 422 with path details', () => {
    assert.deepEqual(parseOrThrow(schema, { name: 'ok' }), { name: 'ok' });
    try {
      parseOrThrow(schema, { name: 'x' });
      assert.fail('expected a validation error');
    } catch (err) {
      assert.equal(err.statusCode, 422);
      assert.equal(err.code, 'VALIDATION_ERROR');
      assert.equal(err.details[0].path, 'name');
    }
  });

  it('validateBody rejects bad and unknown fields with 422, and a missing body is validated as {}', async () => {
    const app = appWith(validateBody(schema));
    const bad = await request(app).post('/t').send({ name: 'ok', extra: 1 });
    assert.equal(bad.status, 422);
    assert.equal(bad.body.error.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(bad.body.error.details));

    const empty = await request(app).post('/t');
    assert.equal(empty.status, 422);

    const ok = await request(app).post('/t').send({ name: 'ok' });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.body, { name: 'ok' });
  });

  it('validateParams stores parsed params in req.validParams', async () => {
    const app = appWith(validateParams(z.object({ id: z.uuid() })));
    assert.equal((await request(app).post('/t/not-a-uuid')).status, 422);
    const id = '6f1c2b8e-4d3a-4f5b-9c7d-1e2f3a4b5c6d';
    const ok = await request(app).post(`/t/${id}`);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.params, { id });
  });
});

describe('resolveRoles / primaryRole', () => {
  const lists = { adminEmails: ['owner@example.test'], astrologerEmails: ['owner@example.test', 'astro@example.test'] };

  it('gives CUSTOMER to anyone not on a list, including a missing email', () => {
    assert.deepEqual(resolveRoles('someone@example.test', lists), ['CUSTOMER']);
    assert.deepEqual(resolveRoles(null, lists), ['CUSTOMER']);
    assert.deepEqual(resolveRoles('', lists), ['CUSTOMER']);
  });

  it('matches case-insensitively and can give both ADMIN and ASTROLOGER', () => {
    assert.deepEqual(resolveRoles('  Owner@Example.TEST ', lists), ['ADMIN', 'ASTROLOGER']);
    assert.deepEqual(resolveRoles('astro@example.test', lists), ['ASTROLOGER']);
  });

  it('picks the highest role', () => {
    assert.equal(primaryRole(['ASTROLOGER', 'ADMIN']), 'ADMIN');
    assert.equal(primaryRole(['ASTROLOGER']), 'ASTROLOGER');
    assert.equal(primaryRole(['CUSTOMER']), 'CUSTOMER');
    assert.equal(primaryRole([]), 'CUSTOMER');
  });
});

describe('errorHandler and database errors', () => {
  const PII = 'pii-person@example.test';
  // Shaped like a Prisma 7 driver-adapter error: the row values sit in the message and in meta.
  function prismaError(sqlState, prismaCode = 'P2010') {
    const err = new Error(`Raw query failed. Key (email)=(${PII}) conflicts`);
    err.name = 'PrismaClientKnownRequestError';
    err.code = prismaCode;
    err.meta = { driverAdapterError: { cause: { originalCode: sqlState, originalMessage: `Key (email)=(${PII})` } } };
    return err;
  }
  function appThrowing(err) {
    const { logger, lines } = captureLogger();
    const app = express();
    app.use(requestId());
    app.get('/boom', () => { throw err; });
    app.use(errorHandler({ logger }));
    return { app, lines };
  }

  it('maps an unmapped unique violation to 409 ALREADY_EXISTS without leaking row values', async () => {
    const { app, lines } = appThrowing(prismaError('23505', 'P2002'));
    const res = await request(app).get('/boom');
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ALREADY_EXISTS');
    assert.ok(!JSON.stringify(res.body).includes(PII));
    assert.ok(!JSON.stringify(lines).includes(PII));
  });

  it('logs only the SQLSTATE for a deadlock that ran out of retries (503 CONCURRENT_UPDATE)', async () => {
    const { app, lines } = appThrowing(prismaError('40P01'));
    const res = await request(app).get('/boom');
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'CONCURRENT_UPDATE');
    const entry = lines.find((l) => l.msg === 'request failed');
    assert.equal(entry.db.sqlState, '40P01');
    assert.equal(entry.err, undefined);
    assert.ok(!JSON.stringify(lines).includes(PII));
  });

  it('does not log the database cause of an operational error', async () => {
    const wrapped = new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Try later', cause: prismaError('57014') });
    const { app, lines } = appThrowing(wrapped);
    assert.equal((await request(app).get('/boom')).status, 503);
    const entry = lines.find((l) => l.msg === 'request failed');
    assert.equal(entry.db.sqlState, '57014');
    assert.equal(entry.err.code, 'SERVICE_UNAVAILABLE');
    assert.ok(!JSON.stringify(lines).includes(PII));
  });

  it('still returns a generic 500 and logs the error for a non-database failure', async () => {
    const { app, lines } = appThrowing(new Error('internal detail'));
    const res = await request(app).get('/boom');
    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    assert.ok(!JSON.stringify(res.body).includes('internal detail'));
    assert.equal(lines.find((l) => l.msg === 'unhandled error').err.message, 'internal detail');
  });
});
