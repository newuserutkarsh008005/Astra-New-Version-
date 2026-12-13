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

### Error codes (Phase 1)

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

Later phases add domain codes, for example `SLOT_UNAVAILABLE` or `PAYMENT_SIGNATURE_INVALID`, and list them here.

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
8. *(Phase 3)* rate limiting
9. routes: `/health`, `/ready`, `/api/v1`
10. 404 handler
11. error handler

## Health and readiness

| Endpoint | Purpose | Touches DB | Response |
| --- | --- | --- | --- |
| `GET /health` | Liveness: the process is up | Never | 200 `{ data: { status: "ok", uptimeSeconds } }` |
| `GET /ready` | Readiness: can serve traffic | `SELECT 1` with a 2.5 s timeout | 200 `{ data: { status: "ready", checks: { database: "ok" } } }`, or 503 `NOT_READY` with `details.checks.database: "unavailable"` |

The 503 body never includes the database error.

## Validation, pagination and idempotency (from Phase 3)

- **Validation.** Request bodies, params and queries are validated with zod schemas at the route edge. Unknown fields are stripped.
- **Pagination.** Cursor-based: `?limit=20&cursor=<opaque>`, where `limit` is at most 100. The response carries `meta: { nextCursor }`.
- **Idempotency.** State-changing payment and booking endpoints accept an `Idempotency-Key` header (Phase 5/6).
- **Money and time.** Money is integer paise with an explicit `currency: "INR"`. Times are ISO 8601 UTC strings.
