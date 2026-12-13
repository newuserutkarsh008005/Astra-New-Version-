---
name: express-api-engineering
description: Express.js REST API conventions for ASTRA. Use when adding or changing routes, controllers, middleware, request validation, error handling, response formats, pagination, rate limiting, idempotency keys, health/readiness endpoints, webhook endpoints, or environment/config loading.
---

# Express API Engineering (ASTRA)

## Purpose and activation
Keeps every HTTP endpoint consistent, safe and thin. Activate when touching `src/app.js`, `src/server.js`, `src/routes/`, `src/core/middleware/`, `src/core/http/`, `src/config/`, or any module's routes and controllers.

Reference: ARCHITECTURE.md §9 (API architecture), §10 (security), §13.1 (logging).

## ASTRA-specific rules
1. All business routes live under `/api/v1/<module>`. Operational endpoints are `/health` (liveness, no dependency checks), `/ready` (database plus required dependencies) and `/metrics` (protected, only if enabled).
2. Register a route only when its module is implemented in the current phase (§9.1).
3. Controllers parse the request, call one service function and format the response. No business rules, no Prisma.
4. Validate every input (body, params, query, headers that drive behaviour) at the route boundary. Validated, typed values flow into services. Raw `req.body` never reaches a service.
5. Use one centralized error handler and one error hierarchy (for example `AppError` with `statusCode`, a stable `code`, and `isOperational`). Clients never see stack traces, SQL, Prisma error text or provider messages.
6. Use one response envelope for the whole API, defined in Phase 1, for example `{ data, meta }` on success and `{ error: { code, message, details?, requestId } }` on failure. Do not invent per-module formats.
7. Every request gets a correlation ID: accept a safe inbound `X-Request-Id` or generate one, attach it to the Pino child logger, and return it in the response.
8. Configuration is validated once at startup in `src/config/env.js`. The process exits with a clear message listing missing or invalid keys, without printing their values.
9. Express version is pinned in Phase 1. If it is Express 4, async handlers must forward rejections to `next`. Express 5 does this natively. Verify against the pinned version rather than assuming.

## Workflow
1. Check the owning module and the current phase (`backend-architecture`).
2. Define the contract: method, path, auth requirement, roles, ownership rule, request schema, response shape, status codes, error codes, pagination and idempotency.
3. Write the validation schema with the validation library chosen in Phase 1. Do not add a second one.
4. Add the route with auth and permission middleware → validation → controller.
5. Implement the service function (business logic and transactions live there).
6. Add tests: validation failures, auth failures, permission and ownership failures, success, and domain errors.
7. Document the endpoint in `docs/api/`.

## Design patterns
- **Middleware order:** request ID → logger → security headers → CORS (explicit allowlist) → **raw-body webhook routes** → JSON body parser with a size limit → rate limiting → routes → 404 handler → error handler.
- **Webhooks need the raw body.** Mount `express.raw({ type: 'application/json' })` on webhook routes before the global JSON parser, so signatures are verified against the exact bytes received (§6.3).
- **Pagination:** list endpoints always paginate with a server-enforced maximum page size. Prefer cursor pagination (stable sort on `(createdAt, id)`) for growing tables such as bookings, timeline events and notifications. Offset pagination is acceptable for small admin lists.
- **Idempotency keys** for client-retried mutations such as booking creation and payment-order creation. Store `(userId, key, requestHash, responseStatus, responseBody, expiresAt)` in PostgreSQL with a unique constraint. Replay the stored response when the key and hash match. Return 409 or 422 when the same key arrives with a different payload.
- **Rate limiting** without Redis: an in-process store is acceptable while there is one API instance. Before scaling horizontally, record an ADR choosing a PostgreSQL-backed store or accepting per-instance limits. Login, OTP, password reset and token refresh get stricter limits.
- **`trust proxy`:** set it exactly as the hosting provider's proxy chain requires, so client IPs and rate limits are correct. Never use `true` blindly.
- **Graceful shutdown:** on SIGTERM, stop accepting connections, finish in-flight requests with a timeout, then disconnect Prisma.

## Common mistakes to avoid
- Parsing JSON before webhook signature verification, which breaks signatures.
- Returning `500` for validation or domain errors, or `200` with an error body.
- Leaking whether an email exists through different login or reset responses.
- Unbounded `findMany` in list endpoints.
- Reading `process.env` outside `config/env.js`.
- `/health` that queries the database (liveness must not depend on it), or `/ready` that does not.
- Wildcard CORS with credentials.

## Security considerations
- Security headers (helmet or equivalent, once the dependency is approved), a strict CORS allowlist from env, and body size limits.
- Authenticate first, then authorize by role and **resource ownership** (customer A can never read customer B's booking, report or transcript).
- Never log request bodies on auth, payment or webhook routes. Redact `authorization`, `cookie`, tokens and signatures in Pino.
- Error responses carry `requestId` for support, never internals.

## Testing requirements
- HTTP-level integration tests (for example supertest, if approved) for every endpoint covering: 400 on invalid input, 401 without credentials, 403 for the wrong role or owner, 404, the success path, and response envelope shape.
- Tests that `/ready` fails when the database is unavailable and `/health` still succeeds.
- Startup test: missing or invalid environment variables cause a non-zero exit with a helpful message.
- Idempotency replay test for each idempotent endpoint.

## Definition of done
- The contract is documented, the validation schema exists, auth and ownership checks are tested, the error envelope is consistent, pagination is bounded, and logs include the request ID without secrets.

## Documentation requirements
- `docs/api/<module>.md`: endpoints, auth, request and response examples, error codes.
- Update the API conventions document when a convention changes, and add an ADR if it affects every module.
