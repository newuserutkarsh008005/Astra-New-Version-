// Minimal HS256 JWT for access tokens (ADR 0008). The algorithm is pinned: a token whose header
// names anything but HS256 is rejected, so `alg: none` and algorithm confusion cannot pass.
import { createHmac } from 'node:crypto';
import { safeEqual } from './crypto.js';

const HEADER = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');

export class JwtError extends Error {
  constructor(reason) {
    super(`invalid token: ${reason}`);
    this.name = 'JwtError';
    this.reason = reason;
  }
}

const sign = (secret, input) => createHmac('sha256', secret).update(input).digest('base64url');

/**
 * Sign claims. `iat` and `exp` are added from `now` (ms) and `ttlSeconds`.
 * @returns {{ token: string, expiresAt: Date }}
 */
export function signJwt({ secret, claims, ttlSeconds, issuer, audience, now = Date.now() }) {
  const iat = Math.floor(now / 1000);
  const exp = iat + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ ...claims, iss: issuer, aud: audience, iat, exp })).toString(
    'base64url',
  );
  const input = `${HEADER}.${payload}`;
  return { token: `${input}.${sign(secret, input)}`, expiresAt: new Date(exp * 1000) };
}

function decodePart(part) {
  try {
    const value = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Verify signature, algorithm, issuer, audience and expiry. Returns the claims or throws JwtError.
 * `clockSkewSeconds` tolerates small clock differences on `exp` and `iat`.
 */
export function verifyJwt(token, { secret, issuer, audience, now = Date.now(), clockSkewSeconds = 30 }) {
  if (typeof token !== 'string' || token.length > 4096) throw new JwtError('malformed');
  const parts = token.split('.');
  if (parts.length !== 3) throw new JwtError('malformed');
  const [headerPart, payloadPart, signature] = parts;

  const header = decodePart(headerPart);
  if (!header || header.alg !== 'HS256' || (header.typ !== undefined && header.typ !== 'JWT')) {
    throw new JwtError('algorithm');
  }
  if (!safeEqual(signature, sign(secret, `${headerPart}.${payloadPart}`))) throw new JwtError('signature');

  const claims = decodePart(payloadPart);
  if (!claims) throw new JwtError('malformed');
  const nowSeconds = Math.floor(now / 1000);
  if (claims.iss !== issuer) throw new JwtError('issuer');
  if (claims.aud !== audience) throw new JwtError('audience');
  if (!Number.isInteger(claims.exp) || claims.exp + clockSkewSeconds <= nowSeconds) throw new JwtError('expired');
  if (!Number.isInteger(claims.iat) || claims.iat - clockSkewSeconds > nowSeconds) throw new JwtError('not yet valid');
  return claims;
}
