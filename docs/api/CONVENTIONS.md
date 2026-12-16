# API conventions

Status: **Implemented** for the parts that exist in Phase 1: envelopes, errors, request ids, health and readiness, and middleware order. The rest of this document is the rule that later phases follow.

## Versioning and paths

- Business routes live under `/api/v1`. A breaking change gets `/api/v2`. Additive changes stay in v1.
- `GET /health` and `GET /ready` are unversioned and sit at the root.
- Resource paths are plural, kebab-case nouns: `/api/v1/bookings/:bookingId`. Actions that are not CRUD use a sub-resource verb: `POST /api/v1/bookings/:id/cancel`.
- JSON fields are camelCase.

## Responses

Success:

```json
{ "data": { }, "meta": { } }
```

- `meta` is optional. It is used for pagination.
- Status codes: 200 for a read or update, 201 for a create, 204 for no body.

Error:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Human-readable text", "details": [ ], "requestId": "…" } }
```

- `code` is a stable UPPER_SNAKE string that clients can switch on. `message` may change.
- `details` is optional. For validation errors it holds `{ path, message }` items.
- 5xx errors never include stack traces, SQL, provider responses or internal messages.

### Error codes (Phase 1, `src/core/errors/app-error.js`)

| HTTP | code | When |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Generic bad input |
| 400 | `INVALID_JSON` | Body is not valid JSON |
| 422 | `VALIDATION_ERROR` | Request fails schema validation |
| 401 | `UNAUTHORIZED` | Missing or invalid credentials |
| 403 | `FORBIDDEN` | Authenticated but not allowed |
| 404 | `NOT_FOUND` / `ROUTE_NOT_FOUND` | Resource or route does not exist |
| 409 | domain code | State conflict; `conflict(code, …)` takes a specific code such as `SLOT_UNAVAILABLE` |
| 413 | `PAYLOAD_TOO_LARGE` | Body over 100 kB |
| 415 | `UNSUPPORTED_ENCODING` | Unsupported body encoding |
| 500 | `INTERNAL_ERROR` | Anything unexpected (logged with the request id) |
| 503 | `NOT_READY` / `SERVICE_UNAVAILABLE` | Dependency down |

### Domain conflict codes (409)

| code | Module | When |
| --- | --- | --- |
| `CHART_IN_USE` | customers | Deleting a birth chart that an upcoming booking (`PENDING_PAYMENT` or `CONFIRMED`, not yet ended) uses |
| `CANNOT_MODERATE_SELF` | admin | An admin tried to suspend themselves |
| `PROTECTED_ACCOUNT` | admin | The target is on `ADMIN_EMAILS` |
| `INVALID_STATUS_TRANSITION` | admin | Suspending a user who is not `ACTIVE`, or reactivating one who is not `SUSPENDED`; `details.status` is the current status |
| `INVALID_STATUS_TRANSITION` | bookings | The booking state machine (`src/modules/bookings/policy.js`) does not allow the change; `details: { from, to }` |
| `SLOT_UNAVAILABLE` | availability, bookings | The slot is blocked, held or booked (checked under the schedule lock; the exclusion constraint is the backstop) |
| `SLOT_HAS_BOOKINGS` | availability | Blocking a day or slot that a booking or live hold occupies |
| `ACTIVE_HOLD_EXISTS` | bookings | The customer already has an unexpired `PENDING_PAYMENT` hold; `details.bookingId` names it |
| `NOT_RESCHEDULABLE` | bookings | Rescheduling or proposing for a booking that is not `CONFIRMED` |
| `PROPOSAL_PENDING` | bookings | Customer reschedule while an astrologer proposal is open, or a second proposal |
| `RESCHEDULE_LIMIT_REACHED` | bookings | The customer has already used their one free reschedule (D-21) |
| `SAME_SLOT` | bookings | The new time equals the current one |
| `NO_OPEN_PROPOSAL` | bookings | Accepting or declining when there is no open proposal |
| `CONCURRENT_UPDATE` | bookings | A guarded update found the booking changed since it was read; reload and retry (409 here, unlike the database-mapped 503 below) |

### Other Phase 5 codes

| HTTP | code | When |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Malformed booking-list cursor |
| 422 | `OUTSIDE_BOOKING_WINDOW` | The slot is before `windowStartDays`, after `windowEndDays` or in the past; `details: { from, to, timezone }` |
| 422 | `RESCHEDULE_TOO_LATE` | Customer reschedule or astrologer proposal less than `rescheduleMinHours` (24 h) before the start |
| 422 | `VALIDATION_ERROR` | Also used for rule checks on configuration (slot end after start, no overlapping slots, `windowEndDays` after `windowStartDays`, distinct refund tiers with a `minHours: 0` tier) and for a `startsAt` that is not a configured slot start |
| 503 | `CONFIG_MISSING` | No configuration version exists yet (the session price has no default) |

### Database-mapped codes (Phase 2, `src/database/errors.js`)

Constraint violations are turned into domain errors instead of 500s. A module can map a specific constraint name to its own error first.

| HTTP | code | Cause |
| --- | --- | --- |
| 409 | `SLOT_UNAVAILABLE` | Exclusion constraint (`23P01`): overlapping active booking |
| 409 | `ALREADY_EXISTS` | Unique violation (`23505` / `P2002`) |
| 409 | `INVARIANT_VIOLATION` | Check constraint (`23514`) or guarded trigger (`55000`) |
| 409 | `REFERENCE_CONFLICT` | Foreign key violation (`23503` / `P2003`) |
| 503 | `CONCURRENT_UPDATE` | Serialization failure or deadlock (`40001`, `40P01`); the client may retry |

`details.constraint` names the constraint. The database message, detail and Prisma `meta` are never returned or logged: logs get only the error name, SQL state, constraint name and Prisma code.

### Auth and rate-limit codes (Phase 3)

| HTTP | code | When |
| --- | --- | --- |
| 400 | `OAUTH_STATE_INVALID` | Callback state unknown, expired, already used, or not bound to this browser |
| 400 | `LOGIN_FAILED` | Google rejected the code or the ID token failed a check |
| 401 | `INVALID_REFRESH_TOKEN` | Refresh token unknown, rotated, revoked or expired |
| 403 | `ACCOUNT_DISABLED` | Account suspended or deleted |
| 409 | `EMAIL_IN_USE` | The Google email belongs to another account |
| 429 | `RATE_LIMITED` | Limit exceeded; `details.limiter` names it, `Retry-After` is set |
| 503 | `AUTH_NOT_CONFIGURED` | Google client id or secret not set |
| 503 | `GOOGLE_UNAVAILABLE` | Google timed out or failed |

Later phases add domain codes, for example `PAYMENT_SIGNATURE_INVALID` (Phase 6), and list them here.

Throw `AppError` (`src/core/errors/app-error.js`) for expected failures. Anything else becomes a 500.

## Request id

- The `X-Request-Id` request header is accepted if it matches `^[A-Za-z0-9._-]{1,128}$`. Otherwise a UUID is generated.
- The id is returned in the `X-Request-Id` response header and in every error body.
- Every log line for the request carries it as `reqId`.

## Middleware order (`src/app.js`)

1. `x-powered-by` off; explicit `trust proxy` (`TRUST_PROXY`)
2. request id
3. pino-http request logging (headers not logged; secrets redacted)
4. helmet
5. cors (allow-list from `FRONTEND_ORIGIN`)
6. *(Phase 6)* raw-body parser for the Razorpay webhook route only, before JSON parsing
7. `express.json` with a 100 kB limit
8. rate limiting (Phase 3, in-memory fixed window per IP, `src/core/middleware/rate-limit.js`): `api` 300/min on all of `/api/v1`; `authStart` 20/min, `authCallback` 10/min, `authRefresh` 30/min; `maintenance` 10/min on `/internal/maintenance/run` (Phase 5). Responses carry `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`. Counters are per process, which is enough for one free-tier instance.
9. routes: `/health`, `/ready`, `/internal/maintenance/run` (Phase 5; secret header, 404 when `MAINTENANCE_CRON_SECRET` is unset), `/api/v1`
10. 404 handler
11. error handler

## Health and readiness

| Endpoint | Purpose | Touches DB | Response |
| --- | --- | --- | --- |
| `GET /health` | Liveness: the process is up | Never | 200 `{ data: { status: "ok", uptimeSeconds } }` |
| `GET /ready` | Readiness: can serve traffic | `SELECT 1` with a 2.5 s timeout | 200 `{ data: { status: "ready", checks: { database: "ok" } } }`, or 503 `NOT_READY` with `details.checks.database: "unavailable"` |

The 503 body never includes the database error.

## Validation, pagination and idempotency (from Phase 3)

- **Validation.** Request bodies, params and queries are validated with zod schemas. Schemas are strict: an unknown field is rejected with 422 `VALIDATION_ERROR`, so a client cannot slip in fields such as an owner id or role.
- **Pagination.** Cursor-based: `?limit=20&cursor=<opaque>`, where `limit` is at most 100. The response carries `meta: { nextCursor }`. Ordering is keyset on `(createdAt, id)` descending (newest first), so pages stay stable while rows are inserted. The cursor is base64url JSON `{ c: createdAt ISO string, i: id }` and is opaque to clients; a malformed cursor answers 400 `BAD_REQUEST`. `nextCursor` is `null` on the last page. First used by `GET /admin/users` (Phase 4). Booking lists (`GET /bookings`, `/astrologer/bookings`, `/admin/bookings`, Phase 5) use the same shape but order by `(startsAt, id)` descending, with the cursor `{ s: startsAt, i: id }`, and accept an optional `status` filter.
- **Idempotency.** `Idempotency-Key` support is deferred to Phase 6, where it matters for payment creation. Phase 5 booking writes are safe to repeat without it: a customer can hold only one active reservation (a retried `POST /bookings` answers 409 `ACTIVE_HOLD_EXISTS` with the existing `bookingId`), abandoning an expired hold is a no-op, and every status change is a guarded update that refuses a second application.
- **Money and time.** Money is integer paise with an explicit `currency: "INR"`. Times are ISO 8601 UTC strings.
