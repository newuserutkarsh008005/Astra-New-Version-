import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createGoogleOAuth, GoogleRejectedError, GoogleUnavailableError } from '../../../src/integrations/google/oauth.js';
import { createFakeGoogle, FAKE_CLIENT } from './fake-google.js';

function setup() {
  const fake = createFakeGoogle();
  const google = createGoogleOAuth({ ...FAKE_CLIENT, fetchImpl: fake.fetchImpl });
  const nonceMatches = (n) => n === 'the-nonce';
  return { fake, google, nonceMatches };
}

const rejects = (promise, reason) =>
  assert.rejects(promise, (err) => err instanceof GoogleRejectedError && err.reason === reason);

describe('google oauth adapter', () => {
  it('builds an authorization URL with identity scopes, PKCE S256, state and nonce only', () => {
    const { google } = setup();
    const url = new URL(google.buildAuthorizationUrl({ state: 's', nonce: 'n', codeChallenge: 'c' }));
    assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(url.searchParams.get('scope'), 'openid email profile');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.equal(url.searchParams.get('state'), 's');
    assert.equal(url.searchParams.get('nonce'), 'n');
    assert.equal(url.searchParams.get('redirect_uri'), FAKE_CLIENT.redirectUri);
    assert.equal(url.searchParams.get('client_secret'), null);
  });

  it('exchanges a code and verifies the ID token', async () => {
    const { fake, google, nonceMatches } = setup();
    const code = fake.issueCode({ nonce: 'the-nonce', email: 'Mixed@Example.TEST' });
    const { idToken } = await google.exchangeCode({ code, codeVerifier: 'v'.repeat(43) });
    const identity = await google.verifyIdToken(idToken, { nonceMatches });
    assert.deepEqual(identity, { sub: 'google-sub-1', email: 'mixed@example.test', name: 'Test Person', picture: 'https://example.test/p.png' });
  });

  it('caches the JWKS between verifications', async () => {
    const { fake, google, nonceMatches } = setup();
    for (let i = 0; i < 3; i++) {
      await google.verifyIdToken(fake.signIdToken(fake.claimsFor({ nonce: 'the-nonce' })), { nonceMatches });
    }
    assert.equal(fake.state.calls.jwks, 1);
  });

  it('rejects a bad code as a rejection, not an outage', async () => {
    const { google } = setup();
    await rejects(google.exchangeCode({ code: 'unknown', codeVerifier: 'v' }), 'invalid_grant');
  });

  it('maps network errors, timeouts and 5xx to GoogleUnavailableError', async () => {
    for (const fail of ['network', 'timeout', 500, 503]) {
      const { fake, google } = setup();
      fake.state.tokenFail = fail;
      await assert.rejects(google.exchangeCode({ code: 'x', codeVerifier: 'v' }), GoogleUnavailableError);
    }
  });

  it('rejects wrong issuer, audience, expiry, nonce, unverified email and missing subject', async () => {
    const { fake, google, nonceMatches } = setup();
    const v = (overrides) => google.verifyIdToken(fake.signIdToken(fake.claimsFor({ nonce: 'the-nonce', ...overrides })), { nonceMatches });
    await rejects(v({ iss: 'https://evil.example' }), 'id_token_issuer');
    await rejects(v({ aud: 'another-client' }), 'id_token_audience');
    await rejects(v({ exp: Math.floor(Date.now() / 1000) - 3600 }), 'id_token_expired');
    await rejects(v({ iat: Math.floor(Date.now() / 1000) + 3600 }), 'id_token_not_yet_valid');
    await rejects(v({ nonce: 'other-nonce' }), 'id_token_nonce');
    await rejects(v({ email_verified: false }), 'email_not_verified');
    await rejects(v({ email_verified: 'true' }), 'email_not_verified');
    await rejects(v({ sub: '' }), 'id_token_subject');
  });

  it('rejects a token signed by another key, a forged alg or an unknown kid', async () => {
    const { fake, google, nonceMatches } = setup();
    const claims = fake.claimsFor({ nonce: 'the-nonce' });
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    await rejects(google.verifyIdToken(fake.signIdToken(claims, { key: other }), { nonceMatches }), 'id_token_signature');
    await rejects(google.verifyIdToken(fake.signIdToken(claims, { alg: 'HS256' }), { nonceMatches }), 'id_token_algorithm');
    await rejects(google.verifyIdToken(fake.signIdToken(claims, { keyId: 'nope' }), { nonceMatches }), 'id_token_unknown_key');
    await rejects(google.verifyIdToken('a.b', { nonceMatches }), 'id_token_malformed');
  });

  it('reports an unreachable JWKS endpoint as unavailable', async () => {
    const { fake, google, nonceMatches } = setup();
    fake.state.jwksFail = true;
    await assert.rejects(
      google.verifyIdToken(fake.signIdToken(fake.claimsFor({ nonce: 'the-nonce' })), { nonceMatches }),
      GoogleUnavailableError,
    );
  });
});
