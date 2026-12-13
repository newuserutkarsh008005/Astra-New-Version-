# OAuth flows: Google login vs Google Meet

ARCHITECTURE.md §8.2 and R-AUTH-5 require two **separate** flows. Only the login flow exists in Phase 3.

| | Login (implemented) | Calendar / Meet authorization (planned) |
|---|---|---|
| Who | Every user | The owner-astrologer only |
| Scopes | `openid email profile` (`LOGIN_SCOPES`) | Calendar event scopes, requested only in this flow |
| Tokens kept | None from Google; only the verified identity (`googleSub`, email, name, picture) | Google refresh token, AES-256-GCM encrypted in `google_credentials` |
| Revocation | ASTRA session revocation (`token-lifecycle.md`) | Disconnect endpoint deletes `google_credentials` and revokes at Google |
| Phase | 3 | 7 (consultations and meetings) |

Login tokens are never used for Calendar or Meet calls, and login never asks for Calendar scopes.

## Login flow (Authorization Code + PKCE)

1. **`POST /auth/google/start`** `{ redirectPath? }`
   - `redirectPath` must be a same-site path (starts with one `/`, no `//`, `\` or whitespace): open-redirect guard.
   - The server creates random `state`, `nonce`, `binding` and a PKCE verifier. It stores, in `oauth_states`: HMAC hashes of state, nonce and binding, the verifier encrypted with `TOKEN_ENCRYPTION_KEY`, the redirect path and `expiresAt` = now + 10 minutes.
   - Returns `{ authorizationUrl, binding }`. The URL carries `state`, `nonce`, the S256 challenge, `prompt=select_account` and identity scopes only.
   - The frontend keeps `binding` in session storage and sends the browser to `authorizationUrl`.
2. **Google** redirects to `GOOGLE_OAUTH_REDIRECT_URI`, a frontend page, with `code` and `state`.
3. **`POST /auth/google/callback`** `{ code, state, binding }`
   1. **Single use:** an atomic `UPDATE … SET consumedAt WHERE stateHash = ? AND consumedAt IS NULL AND expiresAt > now`. Zero rows → 400 `OAUTH_STATE_INVALID` (unknown, expired or replayed).
   2. **Binding:** constant-time comparison of the binding hash. A mismatch → 400 `OAUTH_STATE_INVALID`; the state is already burned. This stops login CSRF: a state taken from another browser is useless.
   3. Decrypt the PKCE verifier (failure → 400).
   4. **Outside any transaction:** exchange the code with Google, then verify the ID token locally: RS256 against Google's cached JWKS, `iss`, `aud`, `exp`, `nonce` (hash compared in constant time), `email_verified`, `sub` present.
      - Google unreachable, timeout or 5xx → 503 `GOOGLE_UNAVAILABLE`.
      - Bad code or invalid ID token → 400 `LOGIN_FAILED`.
   5. **One transaction:** find the user by `googleSub` (never by email). A suspended or deleted user → 403 `ACCOUNT_DISABLED` (`LOGIN_REFUSED`). Otherwise create or update the user, apply allow-list roles, create the session and refresh token, write `LOGIN_SUCCESS`.
      - The email belongs to another Google account → 409 `EMAIL_IN_USE`. Accounts are never linked by email alone.
   6. Returns the access token, refresh token, expiries, public user and `redirectPath`.

When the Google variables are unset (allowed outside production), both endpoints answer 503 `AUTH_NOT_CONFIGURED`.

## Tests

`test/modules/auth/auth.test.js`: missing, malformed, expired and replayed state; concurrent callbacks with one state (exactly one wins); wrong binding; nonce mismatch; unverified email; Google outage; suspended account; email collision; callback rate limit. `test/integrations/google/oauth.test.js`: scopes and PKCE in the URL, ID-token checks, forged `alg`, unknown `kid`, JWKS caching and outages. All Google calls in tests go to an in-process fake (`test/integrations/google/fake-google.js`); no live Google call is made.
