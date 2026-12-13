# Phase 3 completion: authentication and security

Date: 2026-12-14. Status: **Tested** against local PostgreSQL 14 with a stubbed Google adapter. **Not verified** against real Google, on Neon or in CI.

Login is Google-only (ADR 0001), so there is no password, registration form, email verification or password reset. A first Google sign-in *is* registration.

## Acceptance criteria (ARCHITECTURE.md §15, Phase 3)

| Criterion | Evidence | Result |
| --- | --- | --- |
| Unauthorized access is rejected | `test/modules/auth/auth.test.js`. "access tokens": a missing, malformed, tampered or expired token, or one signed with another secret, gets 401. "requires authentication for every session endpoint". A suspended user is blocked at once, even with a valid access token (403). `test/core/middleware/middleware.test.js` › requireRole: 401 with no principal, 403 with the wrong role. `test/core/security/jwt.test.js`: `alg: none`, algorithm substitution, wrong issuer or audience, and expiry are all rejected. | Met |
| Cross-account access is prevented | "revokes one of the user's own sessions, but not another user's (404)". `/users/me` takes its identity only from the verified principal. "never lets a user change roles or email" (the strict schema rejects `role`, `email` and `userId`). The permission matrix is in `docs/security/permission-matrix.md`. | Met for the routes that exist. Later phases add their ownership tests. |
| Token/session revocation works | "rotates the refresh token; the old one is rejected and its reuse revokes the session", "lets exactly one of two concurrent refreshes with the same token succeed", "rejects refresh after the 30-day session expires", "logout revokes the current session only", "logout-all revokes every session of the user", "refuses refresh for a suspended user". | Met |
| OAuth state validation prevents replay | "rejects a replayed state, even with a fresh code", "allows exactly one of two concurrent callbacks with the same state", "rejects an expired state", "rejects a missing, unknown or malformed state", "rejects a wrong binding (state used from another browser) and burns the state", "rejects an ID token whose nonce does not match". | Met |

## Tasks

| Task | Status (§18) | Where |
| --- | --- | --- |
| Registration | IMPLEMENTED AND VERIFIED (as first Google sign-in) | `src/modules/auth/service.js`, "creates a CUSTOMER, a session and a token pair" |
| Login | IMPLEMENTED AND VERIFIED (stubbed Google) | same; "signs the same Google account in to the same user on a second login" |
| Google OAuth | IMPLEMENTED BUT NOT VERIFIED against real Google | `src/integrations/google/oauth.js` (PKCE S256, state, nonce, ID-token checks against JWKS), `test/integrations/google/oauth.test.js` (local JWKS and token endpoint). `GOOGLE_*` keys are empty, so no live sign-in has been tried. |
| Password handling, if enabled | NOT IMPLEMENTED: not enabled (ADR 0001) | n/a |
| Session lifecycle | IMPLEMENTED AND VERIFIED | fixed 30-day sessions, session list and single-session revoke (`docs/security/token-lifecycle.md`) |
| Token rotation | IMPLEMENTED AND VERIFIED | guarded `updateMany`; reuse revokes the session (ADR 0008) |
| Logout and revocation | IMPLEMENTED AND VERIFIED | `/auth/logout`, `/auth/logout-all`, `DELETE /auth/sessions/:id` |
| Role-based access control | IMPLEMENTED AND VERIFIED | `src/core/middleware/require-role.js`, `src/modules/users/roles.js`. Roles come from `ADMIN_EMAILS` / `ASTROLOGER_EMAILS` and are re-applied at login and refresh ("applies ADMIN_EMAILS at the next login", "applies a role change at refresh"). |
| Resource ownership checks | IMPLEMENTED AND VERIFIED for sessions and the user profile | owner-scoped queries that return 404 when the caller is not the owner. Bookings, consultations and reports come in later phases. |
| Rate limiting | IMPLEMENTED AND VERIFIED | `src/core/middleware/rate-limit.js` (in-memory, per IP; a single process, ADR 0002). Tests: "allows up to the limit, then answers 429", "rate-limits the callback per IP with 429". |
| Security audit logging | IMPLEMENTED AND VERIFIED | `src/modules/auth/audit.js` writes `audit_logs` rows. The catalogue is in `docs/security/audit-events.md`. Tests assert LOGIN_SUCCESS, LOGIN_REFUSED and ROLE_CHANGED. "never writes tokens, codes, bindings or state to the logs". |

## Deliverables

| Deliverable | Location |
| --- | --- |
| Auth module | `src/modules/auth/`, `src/modules/users/`, `src/core/security/` (JWT on `node:crypto`, HMAC, AES-256-GCM, PKCE), `src/integrations/google/` |
| Authorization middleware | `src/core/middleware/require-auth.js`, `require-role.js`, `rate-limit.js`, `src/core/http/validate.js` |
| Security tests | `test/modules/auth/auth.test.js` (real PostgreSQL), `test/core/security/*.test.js`, `test/core/middleware/middleware.test.js`, `test/integrations/google/oauth.test.js`, `test/architecture/boundaries.test.js` (module boundary check) |
| Permission matrix | `docs/security/permission-matrix.md`, plus `token-lifecycle.md`, `oauth-flows.md`, `key-management.md` and `audit-events.md` |
| Decision | ADR 0008 (token strategy: bearer tokens in JSON, no cookies; HS256 access token, 15 min; hashed rotating refresh token; PKCE plus state, nonce and binding). **Needs the owner's review**, like ADRs 0001–0007. |
| Migration | `prisma/migrations/20261213203101_oauth_state_nonce_binding/` (adds `nonceHash` and `bindingHash` to `oauth_states`; rollback in `docs/database/MIGRATIONS.md`) |

Phase 3 added no npm dependencies. `package.json` is unchanged since Phase 2.

## Test runs (this session)

```
$ TEST_DATABASE_URL=postgresql://astra@localhost:5433/astra_test npm test
ℹ tests 152  ℹ suites 38  ℹ pass 152  ℹ fail 0  ℹ cancelled 0  ℹ skipped 0   (exit 0)

$ prisma migrate deploy                      # fresh database astra_clean
All migrations have been successfully applied.

$ prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
astra_dev:  No difference detected.   (exit 0)
astra_test: No difference detected.   (exit 0)
```

## Scheduling notes (deviations from earlier drafts, not from §15)

- **Account deletion** is moved to Phase 6. D-30 requires future bookings to be cancelled and refunded first, and refunds do not exist until Phase 6. Since Phase 3, any user status other than `ACTIVE` is refused at login, at refresh and on every authenticated request.
- **The clean-up job for expired OAuth states and sessions** comes in Phase 5, with the first pg-boss worker. Until then, expired rows are inert: they are rejected by `expiresAt` checks.
- **Google Calendar/Meet credentials** (a separate flow from login, §8.2) are Phase 7. The AES-256-GCM primitive they will use exists and is tested now.
- **Admin user management** (suspend and reactivate, with the `USER_SUSPENDED` and `USER_REACTIVATED` audit events) is Phase 4.

## Blocked or not verified

- **BLOCKED on the owner:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_OAUTH_REDIRECT_URI` are empty, so the Google endpoints return 503 AUTH_NOT_CONFIGURED. `ADMIN_EMAILS` is empty; production startup refuses to run without it.
- No live Google sign-in has been tried. Google's OAuth consent-screen verification is outside this repository.
- Rate limits are in memory, so they reset on restart and are per process. That is correct for the single-process deployment (ADR 0002). It must be revisited if a second web process is ever added.
- CI has not run, because nothing has been pushed. The migration has not been applied to Neon.
- The `npm audit` finding on `effect` (via the Prisma CLI only) is unchanged from Phase 2.
