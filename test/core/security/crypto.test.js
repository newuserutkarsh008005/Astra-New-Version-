import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { decrypt, encrypt, hmacSha256, pkceChallenge, randomToken, safeEqual } from '../../../src/core/security/crypto.js';

const key = randomBytes(32).toString('base64');

describe('security crypto', () => {
  it('produces 32-byte base64url random tokens that differ', () => {
    const a = randomToken();
    const b = randomToken();
    assert.match(a, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(a, b);
  });

  it('hmacSha256 is deterministic per key', () => {
    assert.equal(hmacSha256('k1', 'v'), hmacSha256('k1', 'v'));
    assert.notEqual(hmacSha256('k1', 'v'), hmacSha256('k2', 'v'));
    assert.match(hmacSha256('k1', 'v'), /^[0-9a-f]{64}$/);
  });

  it('safeEqual compares strings and rejects non-strings', () => {
    assert.equal(safeEqual('abc', 'abc'), true);
    assert.equal(safeEqual('abc', 'abd'), false);
    assert.equal(safeEqual('abc', 'abcd'), false);
    assert.equal(safeEqual(undefined, 'abc'), false);
  });

  it('computes the RFC 7636 appendix B PKCE challenge', () => {
    assert.equal(
      pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('round-trips AES-256-GCM in the v1 envelope with a fresh IV each time', () => {
    const a = encrypt(key, 'code-verifier');
    const b = encrypt(key, 'code-verifier');
    assert.match(a, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    assert.notEqual(a, b);
    assert.equal(decrypt(key, a), 'code-verifier');
    assert.ok(!a.includes('code-verifier'));
  });

  it('rejects tampering, a wrong key, wrong AAD and unknown formats', () => {
    const envelope = encrypt(key, 'secret value');
    const [v, iv, tag, ct] = envelope.split('.');
    const flipped = Buffer.from(ct, 'base64url');
    flipped[0] ^= 1;
    assert.throws(() => decrypt(key, [v, iv, tag, flipped.toString('base64url')].join('.')));
    assert.throws(() => decrypt(randomBytes(32).toString('base64'), envelope));
    assert.throws(() => decrypt(key, envelope, 'other-context'));
    assert.throws(() => decrypt(key, `v2.${iv}.${tag}.${ct}`), /unsupported/);
    assert.throws(() => decrypt(key, 'garbage'), /unsupported/);
  });
});
