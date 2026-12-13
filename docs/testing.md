# Testing

## Tools

- The `node:test` runner (built into Node), with `supertest` for HTTP tests. No other test framework.
- Tests run serially (`--test-concurrency=1`) because they share one test database.
- Tests never call real third-party services (Google, Razorpay, Gemini, Supabase, Gmail). Adapters are replaced with fakes.

## Commands

```bash
npm test                                   # DB-dependent tests are skipped with a reason
TEST_DATABASE_URL=postgresql://... npm test # full suite against a real Postgres
```

Tests that need a database use the `needsDb` option from `test/helpers.js`. When `TEST_DATABASE_URL` is unset, they are reported as **skipped**, never as passed. A phase is only complete when the full suite has been run against a real database.

`TEST_DATABASE_URL` must point to a throwaway database. Never point it at Neon production: tests create and truncate data.

## A local test database

Any PostgreSQL 14 or later works. Either:

**A. An existing server.** Create a database, then set `TEST_DATABASE_URL`:

```bash
createdb astra_test
export TEST_DATABASE_URL=postgresql://<user>:<password>@localhost:5432/astra_test
```

**B. A throwaway trust-auth cluster on port 5433**, which is what development used on 2026-12-13. Choose any directory `$PGDIR`:

```bash
initdb -D "$PGDIR/pgdata" -U astra --auth=trust
pg_ctl -D "$PGDIR/pgdata" -o "-p 5433 -k $PGDIR" -l "$PGDIR/pg.log" start
createdb -h localhost -p 5433 -U astra astra_test
createdb -h localhost -p 5433 -U astra astra_dev
export TEST_DATABASE_URL=postgresql://astra@localhost:5433/astra_test
# stop it later:  pg_ctl -D "$PGDIR/pgdata" stop
```

Trust auth means no password. Use it only on a local machine.

## What every change must include

See ARCHITECTURE.md §12 and `.claude/skills/backend-testing-quality`:

- unit tests for business rules;
- integration tests for persistence and HTTP;
- concurrency tests for booking, payment and refund invariants (Phases 5–6);
- security tests: authorization, no secret leakage in errors and logs.

Report the command that was run and its real result. Use the status labels in ARCHITECTURE.md §18.

## CI

`.github/workflows/ci.yml` runs `npm ci` and `npm test` on Node 22 and 24, with a PostgreSQL 16 service container and `TEST_DATABASE_URL` set, so CI never skips the DB tests.
