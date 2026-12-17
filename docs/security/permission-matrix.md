# Permission matrix

Status: **Implemented and tested** for the routes that exist up to Phase 5. Later phases add rows here *before* adding routes (authentication-security skill, workflow step 1).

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
| `GET /customers/me/charts` | access token | `CUSTOMER` | The caller's own charts only | `api` |
| `POST /customers/me/charts` | access token | `CUSTOMER` | Created for the caller; no owner field is accepted (strict schema) | `api` |
| `GET`, `PATCH`, `DELETE /customers/me/charts/:chartId` | access token | `CUSTOMER` | Scoped by `customerId`; another customer's chart → 404. `DELETE` → 409 `CHART_IN_USE` while an upcoming booking uses the chart | `api` |
| `GET /astrologer` | none | — | Public profile of the single allow-listed astrologer (display name, bio, languages, `updatedAt`; never email or user id). 404 when no astrologer is configured, the account is not `ACTIVE`, or no profile exists | `api` |
| `GET /astrologer/profile`, `PUT /astrologer/profile` | access token | `ASTROLOGER` | The caller's own profile (upsert); no owner field accepted | `api` |
| `GET /admin/users` | access token | `ADMIN` | All users; the admin view excludes birth details, phone numbers and provider ids | `api` |
| `POST /admin/users/:userId/suspend` | access token | `ADMIN` | Any user except the caller (409 `CANNOT_MODERATE_SELF`) and allow-listed admins (409 `PROTECTED_ACCOUNT`). Revokes all the user's sessions. Writes `admin_actions` and `USER_SUSPENDED` in the same transaction | `api` |
| `POST /admin/users/:userId/reactivate` | access token | `ADMIN` | A `SUSPENDED` user only. Old sessions stay revoked; the user signs in again. Writes `admin_actions` and `USER_REACTIVATED` | `api` |
| `GET /admin/system/metrics` | access token | `ADMIN` | Aggregate counts only, no personal data. Not audited | `api` |
| `GET /admin/system/jobs` | access token | `ADMIN` | Status counts plus the latest failed rows (ids, event or template key, clipped error). Not audited | `api` |
| `POST /admin/system/maintenance` | access token | `ADMIN` | Runs the same idempotent tasks as `/internal/maintenance/run`. Writes `admin_actions` (`MAINTENANCE_RUN`) for every run, success or failure | `maintenance` |
| `GET /availability/slots`, `GET /availability/config` | none | — | Public: bookable slots inside the booking window (taken and blocked slots are marked, never who holds them) and the current configuration. 503 `CONFIG_MISSING` until an admin sets one | `api` |
| `POST /admin/config` | access token | `ADMIN` | Creates the next configuration version. Writes `admin_actions` (`CONFIG_CHANGED`) and the `CONFIG_CHANGED` audit event in the same transaction | `api` |
| `GET`, `POST /availability/blocks`, `DELETE /availability/blocks/:blockId` | access token | `ASTROLOGER` or `ADMIN` | Single astrologer, so the schedule is shared. Blocking a time a booking holds → 409 `SLOT_HAS_BOOKINGS`; an unknown or removed block → 404 | `api` |
| `POST /bookings` | access token | `CUSTOMER` | Created for the caller; the chart must be the caller's own (another customer's chart → 404). No owner field accepted (strict schema) | `api` |
| `GET /bookings`, `GET /bookings/:bookingId` | access token | `CUSTOMER` | Scoped by `customerId`; another customer's booking → 404. The single-booking view includes the chart snapshot; the list does not | `api` |
| `POST /bookings/:bookingId/abandon`, `/cancel`, `/reschedule`, `/proposal/accept`, `/proposal/decline` | access token | `CUSTOMER` | Scoped by `customerId`; another customer's booking → 404 | `api` |
| `GET /astrologer/bookings`, `GET /astrologer/bookings/:bookingId` | access token | `ASTROLOGER` | Every booking (single astrologer, R-AST-1), including the chart snapshot the customer shared for the session | `api` |
| `POST /astrologer/bookings/:bookingId/cancel`, `/propose` | access token | `ASTROLOGER` | Any `CONFIRMED` booking | `api` |
| `GET /admin/bookings` | access token | `ADMIN` | All bookings, without chart snapshots. Writes `ADMIN_BOOKING_ACCESS` (`action: LIST`) | `api` |
| `GET /admin/bookings/:bookingId` | access token | `ADMIN` | Any booking, with the chart snapshot. Writes `ADMIN_BOOKING_ACCESS` (`action: VIEW`) | `api` |
| `POST /admin/bookings/:bookingId/cancel` | access token | `ADMIN` | Any booking; a reason is required. Writes `admin_actions` (`BOOKING_CANCELLED`) and `ADMIN_BOOKING_ACCESS` (`action: CANCEL`) in the same transaction | `api` |
| `GET /health`, `GET /ready` | none | — | — | none (outside `/api/v1`) |
| `POST /internal/maintenance/run` | `x-maintenance-secret` header (constant-time compare) | — | Runs the idempotent booking sweep (expired holds and proposals). 404 when `MAINTENANCE_CRON_SECRET` is not set; 401 on a wrong secret | `maintenance` 10 (outside `/api/v1`) |

Rate limits come from `RATE_LIMITS` in `src/core/middleware/rate-limit.js`. They are in-memory per process (ADR 0002: one web process), keyed by client IP (`TRUST_PROXY` decides which hop is the client). Over the limit: 429 `RATE_LIMITED` with `Retry-After` and `RateLimit-*` headers.

Known limit: there is no per-account limit on the auth endpoints. Sign-in has no password or OTP to guess, and refresh tokens are 256-bit random values, so per-IP limiting is judged enough for Phase 3. Revisit if credential endpoints such as OTP are added.

Notes on Phase 4 rows:
- An admin is not a customer (roles come from the allow-lists), so admins cannot use the chart routes. Admin access to birth details comes through bookings (Phase 5 notes below).
- `GET /admin/users` shows email addresses and names to admins. Listing is not written to the audit log; only moderation actions are. Revisit if admin listing must be audited.
- Moderation changes take effect immediately: `requireAuth` reads the user's status on every request, so a suspended user gets 403 `ACCOUNT_DISABLED` even with a token minted before the suspension. The tokens are also dead because their sessions are revoked.

Notes on Phase 5 rows:
- Birth details reach the astrologer and admins only as the **chart snapshot** stored on a booking at reservation time, never through the chart routes. The customer list and the admin list leave the snapshot out; single-booking views include it.
- The astrologer sees every booking because there is exactly one astrologer (R-AST-1). If more astrologers are ever added, these queries must be scoped by an assigned astrologer id.
- Every admin read of bookings (list and single) and every admin cancellation writes `ADMIN_BOOKING_ACCESS`. The list event records only the count, not the booking ids.
- An astrologer can cancel or propose a new time only for a `CONFIRMED` booking; the state machine refuses anything else with 409 `INVALID_STATUS_TRANSITION`.

## Phase 6 rows

| Resource | Customer | Astrologer | Admin |
|---|---|---|---|
| Create order / verify payment | own booking only (404 otherwise) | none | none |
| Razorpay webhook | public, signature-verified | | |
| List / issue refunds for a payment | none | none | yes; issuing writes `ADMIN_REFUND_OVERRIDE` + AdminAction |

## Planned rows (later phases; to be confirmed when built)

| Resource | Customer | Astrologer | Admin |
|---|---|---|---|
| Consultations (Phase 7): view, consent, transcript segments | own only; consent and segments per consent | view, start, end, segments | view only, audited, no join link |
| Recordings, AI insights (Phases 8–9) | own only, per consent | assigned to them | read, audited |

Admin access to sensitive customer data will write an audit event (`audit-events.md`).

## Report attachment (ADR 0015)
| Action | CUSTOMER | ASTROLOGER (owner) | ADMIN |
|---|---|---|---|
| `PUT /reports/:id/attachment` | no (403) | yes, before release | no (403) |
| Download the attachment URL | own released report | yes | per the existing report download rules |

## Services (ADR 0016)
| Action | Public | CUSTOMER | ASTROLOGER (owner) | ADMIN |
|---|---|---|---|---|
| `GET /services` (active only) | yes | yes | yes | yes |
| `GET/POST /astrologer/services`, `PATCH/DELETE /astrologer/services/:id` | no (401) | no (403) | yes | no (403) |
