# Permission matrix

Status: **Implemented and tested** for the routes that exist in Phase 3. Later phases add rows here *before* adding routes (authentication-security skill, workflow step 1).

## Roles

| Role | Who | Source |
|---|---|---|
| `CUSTOMER` | Anyone who signs in with a verified Google account | Default |
| `ASTROLOGER` | The single owner-astrologer (R-AST-1) | `ASTROLOGER_EMAILS` (at most one email) |
| `ADMIN` | Operators | `ADMIN_EMAILS` (required in production) |

- Roles are resolved from the user's email and the current allow-lists at **every** sign-in, refresh and authenticated request (D-14, `src/modules/users/roles.js`). Changing an allow-list takes effect on the user's next request without a new login.
- A user can hold several roles (for example ADMIN and ASTROLOGER). Authorization checks the full set (`req.principal.roles`).
- `users.role` stores only the highest role (ADMIN > ASTROLOGER > CUSTOMER) for reporting. It is never used for authorization.
- Roles are never read from the request body, query or token claims.

## Rules every protected route follows

1. **Authentication** — `requireAuth`: a valid access JWT, a live session, an `ACTIVE` user. Failure: 401 `UNAUTHORIZED`; a suspended or deleted user: 403 `ACCOUNT_DISABLED`.
2. **Role** — `requireRole(...roles)`: 401 without a principal, 403 `FORBIDDEN` when no role matches.
3. **Ownership** — enforced in the owning service with a scoped query (`where: { id, userId: principal.userId }`). A resource that exists but belongs to someone else answers **404**, never 403, so its existence is not revealed.
4. Identifiers of the acting user come from `req.principal` only.

## Routes (all under `/api/v1`)

| Method and path | Auth | Roles | Ownership rule | Rate limit (per IP per minute) |
|---|---|---|---|---|
| `POST /auth/google/start` | none | — | — | `authStart` 20, plus `api` 300 |
| `POST /auth/google/callback` | none (state + binding) | — | The state must belong to this browser (binding hash) | `authCallback` 10, plus `api` |
| `POST /auth/refresh` | refresh token in body | — | The token's own session only | `authRefresh` 30, plus `api` |
| `POST /auth/logout` | access token | any | The caller's current session | `api` |
| `POST /auth/logout-all` | access token | any | Every session of the caller | `api` |
| `GET /auth/sessions` | access token | any | The caller's live sessions only | `api` |
| `DELETE /auth/sessions/:id` | access token | any | The caller's own session; another user's id → 404 | `api` |
| `GET /users/me` | access token | any | The caller's own row | `api` |
| `PATCH /users/me` | access token | any | The caller's own row; only `displayName`, `phone`, `timezone` (strict schema; role and email cannot be changed) | `api` |
| `GET /health`, `GET /ready` | none | — | — | none (outside `/api/v1`) |

Rate limits come from `RATE_LIMITS` in `src/core/middleware/rate-limit.js`. They are in-memory per process (ADR 0002: one web process), keyed by client IP (`TRUST_PROXY` decides which hop is the client). Over the limit: 429 `RATE_LIMITED` with `Retry-After` and `RateLimit-*` headers.

Known limit: there is no per-account limit on the auth endpoints. Sign-in has no password or OTP to guess, and refresh tokens are 256-bit random values, so per-IP limiting is judged enough for Phase 3. Revisit if credential endpoints such as OTP are added.

## Planned rows (later phases; to be confirmed when built)

| Resource | Customer | Astrologer | Admin |
|---|---|---|---|
| Customer profile and birth details (Phase 4) | own only | customers with a booking assigned to them | read, audited |
| Bookings (Phase 5) | own only | assigned to them | all, audited |
| Payments and refunds (Phase 6) | own only, read | none | all, audited |
| Consultations, recordings, transcripts, AI insights (Phases 7–9) | own only, per consent | assigned to them | read, audited |

Admin access to sensitive customer data will write an audit event (`audit-events.md`).
