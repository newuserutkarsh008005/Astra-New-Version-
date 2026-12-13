// A fake Google: an RSA signing key, a JWKS endpoint and a token endpoint behind an injected fetch.
// Tests never call the real Google.
import { generateKeyPairSync, sign } from 'node:crypto';

export const FAKE_CLIENT = Object.freeze({
  clientId: 'test-client.apps.googleusercontent.com',
  clientSecret: 'test-client-secret-not-real',
  redirectUri: 'http://localhost:5173/auth/callback',
});

export function createFakeGoogle({ now = Date.now } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = 'fake-kid-1';
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' };

  const state = {
    calls: { token: 0, jwks: 0 },
    tokenStatus: 200,
    jwksFail: false,
    tokenFail: null, // 'network' | 'timeout' | 500
    // code -> claims overrides; the nonce is filled from what the test registers
    codes: new Map(),
  };

  function signIdToken(claims, { alg = 'RS256', keyId = kid, key = privateKey } = {}) {
    const header = Buffer.from(JSON.stringify({ alg, kid: keyId, typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const sig = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), key).toString('base64url');
    return `${header}.${payload}.${sig}`;
  }

  function claimsFor(overrides = {}) {
    const iat = Math.floor(now() / 1000);
    return {
      iss: 'https://accounts.google.com',
      aud: FAKE_CLIENT.clientId,
      sub: 'google-sub-1',
      email: 'person@example.test',
      email_verified: true,
      name: 'Test Person',
      picture: 'https://example.test/p.png',
      iat,
      exp: iat + 3600,
      ...overrides,
    };
  }

  /** Registers a code that the token endpoint will accept; returns the code. */
  function issueCode({ nonce, ...overrides }) {
    const code = `code-${state.codes.size + 1}-${Math.random().toString(36).slice(2)}`;
    state.codes.set(code, claimsFor({ nonce, ...overrides }));
    return code;
  }

  async function fetchImpl(url, init = {}) {
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.startsWith('https://www.googleapis.com/oauth2/v3/certs')) {
      state.calls.jwks += 1;
      if (state.jwksFail) throw new TypeError('fetch failed');
      return json(200, { keys: [jwk] });
    }
    if (url === 'https://oauth2.googleapis.com/token') {
      state.calls.token += 1;
      if (state.tokenFail === 'network') throw new TypeError('fetch failed');
      if (state.tokenFail === 'timeout') throw new DOMException('timed out', 'TimeoutError');
      if (typeof state.tokenFail === 'number') return json(state.tokenFail, { error: 'server_error' });
      const params = new URLSearchParams(init.body);
      const claims = state.codes.get(params.get('code'));
      if (!claims || !params.get('code_verifier')) return json(400, { error: 'invalid_grant' });
      state.codes.delete(params.get('code'));
      return json(200, { id_token: signIdToken(claims), access_token: 'unused', token_type: 'Bearer', expires_in: 3599 });
    }
    throw new Error(`unexpected fetch: ${url}`);
  }

  return { fetchImpl, state, issueCode, signIdToken, claimsFor, kid };
}
