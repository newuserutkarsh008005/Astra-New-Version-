# 0008 — Token strategy: bearer access JWT plus rotating opaque refresh token

- **Status:** Accepted on 2026-12-14 under authority the project owner delegated in chat. Marked for the owner's re-review.
- **Date:** 2026-12-14
- **Decision owner:** Implementation (Phase 3). Login method fixed by ADR 0001 (Google only, no passwords).

## Context

- Sign-in is Google OAuth only (ADR 0001, D-04). There are no passwords, so the password-hashing part of the token ADR the auth skill asks for does not apply.
- The frontend and the API sit on different sites (the frontend host and Render). Browsers block third-party cookies more and more, so a cookie set by the API is not reliably sent by a cross-site frontend.
- R-AUTH-1 to R-AUTH-7 (REQUIREMENTS.md §4.1) need: revocation (logout and logout-all), refresh-token rotation with reuse detection, roles re-checked at refresh, and suspended users refused.
- The free tier runs a single process (ADR 0002) and has no Redis.
- No npm dependency may be added without need (CLAUDE.md).

## Considered alternatives

1. **HttpOnly cookies for both tokens.**
   - Pros: tokens are out of reach of page scripts.
   - Cons: cross-site cookies need `SameSite=None; Secure`, which third-party-cookie blocking breaks. Cookie auth also needs CSRF protection. Rejected for now; revisit if the frontend and API share a site (a custom domain with an `api.` subdomain).
2. **Long-lived JWT, no refresh token.** No revocation path. Rejected (auth skill).
3. **Opaque session ID only, looked up on every request.** Simple and revocable, but cannot carry claims and gives no rotation or reuse detection. Rejected.
4. **Short-lived bearer access JWT plus an opaque rotating refresh token, with a session check on each request (selected).**

## Selected approach

**Access token**
- A JWT signed with HS256 using `JWT_ACCESS_SECRET`. The verifier accepts only HS256, so `alg: none` and algorithm confusion are rejected.
- It is implemented with `node:crypto` (HMAC-SHA256 and `timingSafeEqual`). No JWT library is added.
- Lifetime 15 minutes.
- Claims: `sub` (user id), `sid` (session id), `iss` and `aud` (`astra-api`), `iat`, `exp`.
- It is sent as `Authorization: Bearer <token>`.
- `requireAuth` verifies the signature and claims, then loads the session and user in one query. The request is rejected unless:
  - the session exists, is not revoked and has not expired;
  - the user is `ACTIVE`.
- Logout, logout-all and suspension therefore take effect on the next request, not after 15 minutes. The cost is one indexed primary-key query per request.
- Roles come from the user's email and the current allow-lists (D-14), not from the token.

**Refresh token**
- 32 random bytes, base64url. It is returned in the JSON body and stored only as an HMAC-SHA256 hash keyed with `JWT_REFRESH_SECRET`.
- Rotating `JWT_REFRESH_SECRET` therefore invalidates every refresh token; users sign in again.
- One session is one token family. A session expires 30 days after sign-in; refresh does not extend it. Every token in the family expires with the session.
- Rotation happens in a transaction with a guarded update: `UPDATE refresh_tokens SET rotatedAt = now() WHERE id = ? AND rotatedAt IS NULL AND revokedAt IS NULL`. Only one concurrent caller can succeed.
- **Reuse:** presenting a token that has already been rotated or revoked revokes the whole session and writes a `REFRESH_TOKEN_REUSE` audit event.
- **No grace window.** Two parallel refreshes with the same token give one success; the second is treated as reuse and ends the session. The frontend must run a single refresh at a time (single-flight) and share the result. This is the safer choice for an app without high-latency mobile clients.
- At refresh, the allow-lists are re-checked, a role change is audited, and suspended or deleted users are refused.

**OAuth flow**
- PKCE (S256), `state` and `nonce`. Hashes of `state`, `nonce` and a browser **binding** value are stored in `oauth_states`; the PKCE verifier is encrypted with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`). The record lasts 10 minutes and is single use.
- The browser binding stops login CSRF: `start` returns a random value that the frontend keeps in session storage and sends back with `code` and `state`. A `state` stolen from someone else's browser is useless without it.
- `GOOGLE_OAUTH_REDIRECT_URI` points to a frontend page, which posts `code`, `state` and `binding` to the API. Tokens are returned in the JSON body and never appear in a URL.
- The ID token is verified locally: an RS256 signature against Google's published keys (cached), `iss`, `aud`, `exp`, `nonce` and `email_verified`.

**Storage advice for the frontend**
- Keep the access token in memory.
- Keep the refresh token in memory or session storage, not local storage.
- Sanitise any untrusted content. XSS would expose bearer tokens, so the API's Content Security Policy and the frontend's own CSP matter.

## Consequences

- No CSRF exposure on API calls (no ambient cookie credentials).
- Revocation is immediate at the cost of one primary-key lookup per request. That is acceptable at this scale; revisit if measured.
- XSS on the frontend could steal tokens. The 15-minute access lifetime, rotation with reuse detection and logout-all limit the damage.
- Parallel refreshes from one client end the session (documented frontend contract).
- Key rotation: see `docs/security/key-management.md`.

## Review trigger

- The frontend and API move to the same site: reconsider HttpOnly cookies (alternative 1).
- Mobile clients appear: reconsider a short reuse grace window.
