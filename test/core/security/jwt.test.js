import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { JwtError, signJwt, verifyJwt } from '../../../src/core/security/jwt.js';

const secret = 'test-access-secret-'.padEnd(40, 'x');
const opts = { secret, issuer: 'astra-api', audience: 'astra-api' };
const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);

const issue = (overrides = {}) =>
  signJwt({ ...opts, claims: { sub: 'user-1', sid: 'session-1' }, ttlSeconds: 900, now: NOW, ...overrides }).token;

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const reason = (fn) => {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof JwtError);
    return err.reason;
  }
  assert.fail('expected JwtError');
};

describe('jwt', () => {
  it('signs and verifies claims with iss, aud, iat and exp', () => {
    const { token, expiresAt } = signJwt({ ...opts, claims: { sub: 'u', sid: 's' }, ttlSeconds: 900, now: NOW });
    assert.equal(expiresAt.getTime(), NOW + 900_000);
    const claims = verifyJwt(token, { ...opts, now: NOW + 1000 });
    assert.equal(claims.sub, 'u');
    assert.equal(claims.sid, 's');
    assert.equal(claims.iss, 'astra-api');
  });

  it('rejects expired tokens (with 30 s skew) and future-issued tokens', () => {
    const token = issue();
    assert.ok(verifyJwt(token, { ...opts, now: NOW + 900_000 + 29_000 }));
    assert.equal(reason(() => verifyJwt(token, { ...opts, now: NOW + 900_000 + 30_000 })), 'expired');
    assert.equal(reason(() => verifyJwt(token, { ...opts, now: NOW - 60_000 })), 'not yet valid');
  });

  it('rejects a wrong secret, issuer or audience', () => {
    const token = issue();
    assert.equal(reason(() => verifyJwt(token, { ...opts, secret: 'other'.padEnd(40, 'y'), now: NOW })), 'signature');
    assert.equal(reason(() => verifyJwt(token, { ...opts, issuer: 'other', now: NOW })), 'issuer');
    assert.equal(reason(() => verifyJwt(token, { ...opts, audience: 'other', now: NOW })), 'audience');
  });

  it('rejects alg none and algorithm substitution', () => {
    const payload = b64({ sub: 'admin', iss: 'astra-api', aud: 'astra-api', iat: NOW / 1000, exp: NOW / 1000 + 900 });
    assert.equal(reason(() => verifyJwt(`${b64({ alg: 'none' })}.${payload}.`, { ...opts, now: NOW })), 'algorithm');
    const header = b64({ alg: 'HS512', typ: 'JWT' });
    const sig = createHmac('sha512', secret).update(`${header}.${payload}`).digest('base64url');
    assert.equal(reason(() => verifyJwt(`${header}.${payload}.${sig}`, { ...opts, now: NOW })), 'algorithm');
  });

  it('rejects a tampered payload and malformed input', () => {
    const [h, , s] = issue().split('.');
    const forged = b64({ sub: 'someone-else', sid: 'x', iss: 'astra-api', aud: 'astra-api', iat: NOW / 1000, exp: NOW / 1000 + 900 });
    assert.equal(reason(() => verifyJwt(`${h}.${forged}.${s}`, { ...opts, now: NOW })), 'signature');
    for (const bad of [undefined, '', 'a.b', 'a.b.c.d', 'x'.repeat(5000)]) {
      assert.equal(reason(() => verifyJwt(bad, { ...opts, now: NOW })), 'malformed');
    }
  });
});
