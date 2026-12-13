# 0007 — Prisma 7 with the JavaScript client, the pg driver adapter and database error mapping

- **Status:** Accepted on 2026-12-13 under authority the project owner delegated in chat. Marked for the owner's re-review.
- **Date:** 2026-12-13
- **Decision owner:** Implementation (Phase 2); the stack (Prisma, PostgreSQL) was fixed by ARCHITECTURE.md §3

## Context

- The stack is Node.js with ES Modules and no TypeScript (CLAUDE.md). Prisma is fixed for schema and migrations.
- Prisma 7 removed the built-in query engine: a driver adapter is required, and the datasource URL moves to `prisma.config.js`.
- Neon provides a pooled URL and a direct URL; migrations need the direct one.

## Considered alternatives

1. **Generator `prisma-client`** (the Prisma 7 default). It emits TypeScript source, which this JavaScript-only project cannot import without a build step. Rejected.
2. **Prisma 6.** Older major; would need a later migration. Rejected.
3. **Prisma 7.10.1, generator `prisma-client-js`, `@prisma/adapter-pg` (selected).**

## Selected approach

- `prisma`, `@prisma/client` and `@prisma/adapter-pg` pinned to 7.10.1.
- Generator `prisma-client-js` with output `src/generated/prisma` (gitignored, created by `npm install` through `postinstall: prisma generate`).
- `prisma.config.js` uses `DIRECT_URL`, falling back to `DATABASE_URL`, for the CLI. The application uses `DATABASE_URL` through `src/database/prisma.js` (`createPrisma`), with a small pool, a statement timeout and a connect timeout.
- `withTransaction` runs interactive transactions with a wait limit, a timeout and a bounded retry on serialization failure or deadlock (`40001`, `40P01`).
- **Database errors** are mapped by `toDomainError` in `src/database/errors.js` (a service can override any constraint by name):
  - exclusion violation (`23P01`) → 409 `SLOT_UNAVAILABLE`;
  - unique violation (P2002 / `23505`) → 409 `ALREADY_EXISTS`;
  - CHECK violation (P2039 / `23514`) and append-only refusal (`55000`) → 409 `INVARIANT_VIOLATION`;
  - foreign-key violation (P2003 / `23503`) → 409 `REFERENCE_CONFLICT`;
  - serialization failure or deadlock → 503 `CONCURRENT_UPDATE` (after `withTransaction` retries run out);
  - Prisma `meta`, `detail` and the raw message are never logged or returned, because they can contain row values (personal data). Only the SQLSTATE, Prisma code and constraint name are kept (`describeDbError`).
- **Convention for triggers:** the pg adapter drops the `CONSTRAINT` field of a `RAISE`. Every trigger that enforces an invariant therefore puts the name in its message as `violates check constraint "<name>"` and uses SQLSTATE `23514`; `errors.js` extracts it with `/constraint "([^"]+)"/`.

## Reasons

- Plain JavaScript output; no build step.
- The adapter uses the `pg` driver, which works with Neon and local PostgreSQL alike.

## Consequences

- `npm audit` reports 3 high-severity advisories in `effect`, a dependency of the `prisma` CLI (development and migration time only, not loaded by the running server). The only offered fix is a breaking downgrade. Accepted for now; recheck at every Prisma upgrade.
- Raw invariants (CHECK, partial unique, exclusion, triggers) are hand-written in migrations and listed in `docs/database/DATA-DICTIONARY.md`.

## Revisit conditions

- Prisma ships a JavaScript output for `prisma-client`, or the audit advisories get a non-breaking fix.
