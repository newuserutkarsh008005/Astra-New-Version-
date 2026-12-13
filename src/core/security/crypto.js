// Security primitives built on node:crypto (ADR 0008). No business rules here.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** A random URL-safe token: `bytes` random bytes, base64url-encoded. */
export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

/** HMAC-SHA256 of `value`, hex-encoded. Used to store tokens without storing the tokens. */
export function hmacSha256(key, value) {
  return createHmac('sha256', key).update(value, 'utf8').digest('hex');
}

/** Constant-time string comparison. Different lengths compare unequal without leaking timing on content. */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) {
    // Still spend comparable time so length is the only thing a caller can learn.
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

/** PKCE S256 code challenge for a code verifier (RFC 7636 §4.2). */
export function pkceChallenge(verifier) {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

const ENVELOPE_VERSION = 'v1';

function keyBuffer(base64Key) {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) throw new Error('encryption key must be 32 bytes');
  return key;
}

/**
 * Encrypt a UTF-8 string with AES-256-GCM. Output: `v1.<iv>.<tag>.<ciphertext>` (base64url parts).
 * The version prefix leaves room for key rotation (docs/security/key-management.md).
 */
export function encrypt(base64Key, plaintext, aad = ENVELOPE_VERSION) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyBuffer(base64Key), iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [ENVELOPE_VERSION, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join(
    '.',
  );
}

/** Decrypt a value produced by `encrypt`. Throws on any tampering, wrong key or unknown version. */
export function decrypt(base64Key, envelope, aad = ENVELOPE_VERSION) {
  const parts = typeof envelope === 'string' ? envelope.split('.') : [];
  if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION) throw new Error('unsupported ciphertext format');
  const [, iv, tag, ciphertext] = parts.map((p, i) => (i === 0 ? p : Buffer.from(p, 'base64url')));
  if (iv.length !== 12 || tag.length !== 16) throw new Error('unsupported ciphertext format');
  const decipher = createDecipheriv('aes-256-gcm', keyBuffer(base64Key), iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
