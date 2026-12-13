---
name: backend-testing-quality
description: Testing and verification standards for ASTRA. Use when writing or running unit, integration, concurrency, security or load tests, setting up the test database or CI test job, deciding whether a feature or phase is done, or reporting implementation status.
---

# Backend Testing and Quality (ASTRA)

## Purpose and activation
Tests are built alongside each module (§12), and status claims must be honest (§18). Activate whenever business logic is added or changed, before marking any feature or phase complete, and whenever reporting test results.

Reference: ARCHITECTURE.md §2.1, §12, §18.

## ASTRA-specific rules
1. **Never claim tests passed unless they were executed in this session.** Report the exact command, the pass and fail counts, and any skipped tests. If tests could not run (no database, missing env), say so and mark the feature IMPLEMENTED BUT NOT VERIFIED.
2. The test runner (Node.js built-in `node:test` or Jest) is chosen once in Phase 1 and recorded. Do not mix runners. Use ESM-compatible configuration.
3. Persistence, constraints, transactions and concurrency are tested against a **real PostgreSQL** (local Docker or a dedicated test database), never against Prisma mocks. Mocks are for provider adapters and time.
4. No live third-party calls in automated tests (Razorpay, Google, AI providers, storage). Use recorded fixtures or fake adapters behind the same interface. Optional manual sandbox tests are documented separately.
5. Every new business rule gets tests in the same change.

## Test layers
- **Unit:** state-transition tables, validation, permission decisions, money and rounding, time-zone and slot computation, adapter response normalization, error classification.
- **Integration:** Prisma operations and constraints, auth flows, booking transactions, webhook handling, job handlers with pg-boss, recording ingestion, AI pipeline recovery, HTTP contracts (status codes, envelope, auth).
- **Concurrency (mandatory where listed in §12.3):** same-slot reservation, duplicate webhooks, duplicate job delivery, simultaneous token refresh, cancellation versus confirmation, expiry versus confirmation. Use separate connections and `Promise.all`/`allSettled`, then assert exactly one winner and consistent final state.
- **Security:** 401/403/404 matrices, cross-account access, token reuse, OAuth state replay, log redaction.
- **Performance (Phase 10):** the §12.4 workload, with environment, data size, duration and hardware documented. Report p50/p95/p99, error rate, DB connections, slow queries and lock contention.

## Workflow
1. Write the test cases from the business rule and failure modes first (success, invalid input, unauthorized, conflict, provider failure, duplicate).
2. Isolate test data: truncate or transaction-rollback per test, or a unique schema per worker. Tests must not depend on execution order.
3. Use deterministic time (an injected clock) and deterministic IDs where assertions need them.
4. Run the relevant suite, then the full suite. Record the command and output summary.
5. Assign a §18 status based on what actually ran.

## Design patterns
- Factories or builders for test entities (no shared mutable fixtures, no real personal data).
- Fake adapters that can be scripted to succeed, fail retryably, fail permanently or time out with unknown outcome.
- A test helper that runs a function N times concurrently on separate Prisma clients or connections.
- Migrations applied to a fresh test database at suite start, which also proves migrations apply cleanly.

## Common mistakes to avoid
- Testing only the happy path.
- "Concurrency" tests that run sequentially through one connection.
- Mocking Prisma for code whose correctness depends on constraints or transactions.
- Flaky sleeps instead of awaiting conditions or using controllable clocks.
- Asserting on log text or implementation details instead of behaviour and state.
- Marking work done because the code compiles or the server starts.
- Weakening or skipping a failing test to get green. Fix the cause or report it.

## Security considerations
- Test configuration uses dedicated test secrets and never real credentials. `.env.test` values are dummy, and real ones are not committed.
- Never point tests at a production or shared database.

## Testing requirements (for this skill's own outputs)
- CI runs lint (once configured), migrations on a clean database, and the full test suite on every push or PR within the GitHub Actions free allowance.

## Definition of done
A feature is IMPLEMENTED AND VERIFIED only when all nine §18 criteria hold and the relevant tests were actually executed and passed. Otherwise use the correct lower status and say what is missing.

## Documentation requirements
- `docs/testing.md` (created in Phase 1): the runner, how to start the test database, commands, data-isolation approach and fixture policy.
- Phase completion notes list the tests run, with results. Load-test reports go in `docs/` with their environment details.
