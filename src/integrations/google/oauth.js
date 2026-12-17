// Google sign-in adapter (OpenID Connect authorization-code flow with PKCE). ADR 0008.
// Identity scopes only: the owner's calendar authorization is a separate flow (R-AUTH-5, ARCHITECTURE.md §8.2).
// Normalised errors: GoogleUnavailableError (network, timeout, 5xx: retry later, HTTP 503) and
// GoogleRejectedError (bad code, bad token: the sign-in fails, HTTP 400). Raw provider bodies are never logged.
import { createPublicKey, verify } from 'node:crypto';

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
export const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
export const LOGIN_SCOPES = 'openid email profile';
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
export const CALENDAR_CONNECT_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_JWKS_TTL_MS = 60 * 60 * 1000;
const JWKS_MIN_REFRESH_MS = 60 * 1000; // an unknown kid refetches at most once a minute
const CLOCK_SKEW_SECONDS = 60;

export class GoogleUnavailableError extends Error {
  constructor(reason, options) {
    super(`Google unavailable: ${reason}`, options);
    this.name = 'GoogleUnavailableError';
    this.reason = reason;
  }
}

export class GoogleRejectedError extends Error {
  constructor(reason) {
    super(`Google sign-in rejected: ${reason}`);
    this.name = 'GoogleRejectedError';
    this.reason = reason;
  }
}

function b64urlJson(part) {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    throw new GoogleRejectedError('id_token_malformed');
  }
}

/**
 * @param {object} opts
 * @param {string} opts.clientId
 * @param {string} opts.clientSecret
 * @param {string} opts.redirectUri
 * @param {string} [opts.calendarRedirectUri]  owner Calendar connect callback (a frontend page); optional
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {number} [opts.timeoutMs]
 * @param {number} [opts.jwksTtlMs]
 * @param {() => number} [opts.now]  epoch milliseconds
 */
export function createGoogleOAuth({
  clientId,
  clientSecret,
  redirectUri,
  calendarRedirectUri = null,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  jwksTtlMs = DEFAULT_JWKS_TTL_MS,
  now = Date.now,
}) {
  if (!clientId || !clientSecret || !redirectUri) throw new Error('Google OAuth is not configured');

  let jwks = { keys: new Map(), fetchedAt: -Infinity };

  async function request(url, init) {
    let res;
    try {
      res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      throw new GoogleUnavailableError(err?.name === 'TimeoutError' ? 'timeout' : 'network', { cause: err });
    }
    if (res.status >= 500 || res.status === 429) {
      await res.body?.cancel?.().catch(() => {});
      throw new GoogleUnavailableError(`status_${res.status}`);
    }
    let body;
    try {
      body = await res.json();
    } catch {
      throw new GoogleUnavailableError('invalid_json');
    }
    return { status: res.status, body };
  }

  async function loadJwks() {
    const { status, body } = await request(GOOGLE_JWKS_URL, { method: 'GET' });
    if (status !== 200 || !Array.isArray(body?.keys)) throw new GoogleUnavailableError('jwks_invalid');
    const keys = new Map();
    for (const jwk of body.keys) {
      if (jwk?.kty !== 'RSA' || typeof jwk.kid !== 'string') continue;
      if (jwk.use && jwk.use !== 'sig') continue;
      try {
        keys.set(jwk.kid, createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: 'jwk' }));
      } catch {
        // skip keys that do not parse
      }
    }
    jwks = { keys, fetchedAt: now() };
  }

  async function publicKeyFor(kid) {
    const age = now() - jwks.fetchedAt;
    if (age > jwksTtlMs) await loadJwks();
    let key = jwks.keys.get(kid);
    if (!key && now() - jwks.fetchedAt > JWKS_MIN_REFRESH_MS) {
      await loadJwks(); // Google rotated its keys
      key = jwks.keys.get(kid);
    }
    if (!key) throw new GoogleRejectedError('id_token_unknown_key');
    return key;
  }

  return {
    /** True when the owner Calendar connect flow has a redirect URI. */
    calendarConfigured: Boolean(calendarRedirectUri),

    /** Calendar connect URL: calendar.events only, offline access, consent forced so a refresh token is issued. */
    buildCalendarAuthorizationUrl({ state, codeChallenge, loginHint }) {
      if (!calendarRedirectUri) throw new Error('Google Calendar connect is not configured');
      const url = new URL(GOOGLE_AUTH_URL);
      const params = {
        client_id: clientId,
        redirect_uri: calendarRedirectUri,
        response_type: 'code',
        scope: CALENDAR_CONNECT_SCOPE,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        access_type: 'offline',
        prompt: 'consent',
      };
      if (loginHint) params.login_hint = loginHint;
      url.search = new URLSearchParams(params).toString();
      return url.toString();
    },

    /**
     * Exchanges a Calendar connect code. Never call inside a database transaction.
     * @returns {Promise<{ refreshToken: string | null, accessToken: string | null, expiresIn: number | null, scopes: string[] }>}
     */
    async exchangeCalendarCode({ code, codeVerifier }) {
      if (!calendarRedirectUri) throw new Error('Google Calendar connect is not configured');
      const { status, body } = await request(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          code_verifier: codeVerifier,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: calendarRedirectUri,
        }).toString(),
      });
      if (status !== 200) throw new GoogleRejectedError(typeof body?.error === 'string' ? body.error.slice(0, 64) : `status_${status}`);
      return {
        refreshToken: typeof body?.refresh_token === 'string' ? body.refresh_token : null,
        accessToken: typeof body?.access_token === 'string' ? body.access_token : null,
        expiresIn: Number.isFinite(body?.expires_in) ? body.expires_in : null,
        scopes: typeof body?.scope === 'string' ? body.scope.split(/\s+/).filter(Boolean) : [],
      };
    },

    /** Revokes a token at Google. Best effort: resolves true/false and never throws. */
    async revokeToken(token) {
      try {
        const res = await fetchImpl(GOOGLE_REVOKE_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token }).toString(),
          signal: AbortSignal.timeout(timeoutMs),
        });
        await res.body?.cancel?.().catch(() => {});
        return res.status === 200;
      } catch {
        return false;
      }
    },

    /** The URL the browser is sent to. Only identity scopes. */
    buildAuthorizationUrl({ state, nonce, codeChallenge }) {
      const url = new URL(GOOGLE_AUTH_URL);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: LOGIN_SCOPES,
        state,
        nonce,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      }).toString();
      return url.toString();
    },

    /** Exchanges the authorization code for tokens. Never call inside a database transaction. */
    async exchangeCode({ code, codeVerifier }) {
      const { status, body } = await request(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          code_verifier: codeVerifier,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
        }).toString(),
      });
      if (status !== 200) throw new GoogleRejectedError(typeof body?.error === 'string' ? body.error.slice(0, 64) : `status_${status}`);
      if (typeof body?.id_token !== 'string') throw new GoogleRejectedError('id_token_missing');
      return { idToken: body.id_token };
    },

    /**
     * Verifies an ID token: RS256 signature against Google's keys, iss, aud, exp, iat, nonce, email_verified.
     * @param {string} idToken
     * @param {{ nonceMatches: (nonce: string) => boolean }} checks
     * @returns {Promise<{ sub: string, email: string, name: string | null, picture: string | null }>}
     */
    async verifyIdToken(idToken, { nonceMatches }) {
      if (typeof idToken !== 'string' || idToken.length > 8192) throw new GoogleRejectedError('id_token_malformed');
      const parts = idToken.split('.');
      if (parts.length !== 3) throw new GoogleRejectedError('id_token_malformed');
      const [h, p, s] = parts;
      const header = b64urlJson(h);
      if (header?.alg !== 'RS256' || typeof header.kid !== 'string') throw new GoogleRejectedError('id_token_algorithm');

      const key = await publicKeyFor(header.kid);
      const ok = verify('RSA-SHA256', Buffer.from(`${h}.${p}`), key, Buffer.from(s, 'base64url'));
      if (!ok) throw new GoogleRejectedError('id_token_signature');

      const claims = b64urlJson(p);
      const nowSec = Math.floor(now() / 1000);
      if (!GOOGLE_ISSUERS.has(claims.iss)) throw new GoogleRejectedError('id_token_issuer');
      const audOk = Array.isArray(claims.aud) ? claims.aud.includes(clientId) : claims.aud === clientId;
      if (!audOk) throw new GoogleRejectedError('id_token_audience');
      if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_SECONDS < nowSec) throw new GoogleRejectedError('id_token_expired');
      if (typeof claims.iat === 'number' && claims.iat - CLOCK_SKEW_SECONDS > nowSec) throw new GoogleRejectedError('id_token_not_yet_valid');
      if (typeof claims.nonce !== 'string' || !nonceMatches(claims.nonce)) throw new GoogleRejectedError('id_token_nonce');
      if (typeof claims.sub !== 'string' || claims.sub.length === 0 || claims.sub.length > 255) throw new GoogleRejectedError('id_token_subject');
      if (claims.email_verified !== true || typeof claims.email !== 'string') throw new GoogleRejectedError('email_not_verified');

      return {
        sub: claims.sub,
        email: claims.email.trim().toLowerCase(),
        name: typeof claims.name === 'string' ? claims.name.slice(0, 200) : null,
        picture: typeof claims.picture === 'string' && claims.picture.startsWith('https://') ? claims.picture.slice(0, 2000) : null,
      };
    },
  };
}
