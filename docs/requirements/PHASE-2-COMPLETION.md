# Phase 2 completion: database architecture and design

Date: 2026-12-14 (work started 2026-12-13). Status: **Tested** against local PostgreSQL 14. **Not verified** on Neon or in CI.

## Acceptance criteria (ARCHITECTURE.md §15, Phase 2)

| Criterion | Evidence | Result |
| --- | --- | --- |
| Every model has a clear owner | All 35 models in `prisma/schema.prisma` carry an `// Owner: <module>.` comment. The ownership table is in `docs/database/DATA-DICTIONARY.md` §Models. | Met |
| Relationships and deletion rules are documented | All 55 relations set `onDelete` explicitly. Each model's relations are in `DATA-DICTIONARY.md`, with a deletion-rules summary (Cascade, SetNull and Restrict lists). `ER-DIAGRAM.md` (mermaid) shows all 55 relationships. Retention and anonymisation are in `RETENTION.md`. | Met |
| Critical invariants are enforced in the database where possible | The init migration adds 47 CHECKs, 1 exclusion constraint (`booking_no_overlap`, ADR 0005), 6 partial unique indexes and 3 triggers (credit-balance maintenance, an append-only ledger, a refund-total guard), plus the Prisma uniques and FKs. A real-PostgreSQL test proves each one in `test/database/integrity.test.js` (28 tests, including 3 concurrency tests). Money is integer paise (ADR 0006). | Met |
| Migrations apply to a clean database | `prisma migrate deploy` on a freshly created `astra_clean` database: "All migrations have been successfully applied". `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` on `astra_test`: "No difference detected", exit 0. CI now runs both steps against an empty PostgreSQL 16. | Met (locally) |

## Deliverables

| Deliverable | Location |
| --- | --- |
| ER diagram | `docs/database/ER-DIAGRAM.md` |
| Data dictionary | `docs/database/DATA-DICTIONARY.md`, including every raw constraint Prisma does not show |
| Prisma schema | `prisma/schema.prisma` (35 models, 24 enums), `prisma.config.js` |
| Initial migrations | `prisma/migrations/20261213171607_init/migration.sql` |
| Database indexing document | `docs/database/indexes.md`: each index tied to its query. The EXPLAIN check is deferred to Phase 11, when realistic data exists. |
| Database integrity tests | `test/database/integrity.test.js`, `test/database/transaction.test.js`, `test/database/errors.test.js` |
| Transaction boundaries and migration strategy (tasks) | `docs/database/MIGRATIONS.md`, `src/database/prisma.js` (`withTransaction`), `src/database/errors.js` (SQLSTATE → domain errors) |
| Decisions | ADR 0005 (computed slots with an exclusion constraint), ADR 0006 (money as integer paise), ADR 0007 (Prisma 7 client generation and DB error mapping). **All three need the owner's review.** |

## Test runs (this session)

```
$ TEST_DATABASE_URL=postgresql://astra@localhost:5433/astra_test npm test
ℹ tests 75  ℹ suites 20  ℹ pass 75  ℹ fail 0  ℹ cancelled 0  ℹ skipped 0

$ prisma migrate deploy                      # fresh database astra_clean
All migrations have been successfully applied.

$ prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
No difference detected.   (exit 0)
```

Database: local PostgreSQL 14.20 on port 5433 (a throwaway trust-auth cluster; see `docs/testing.md`).

## Provisional items (do not block Phase 2; confirm before production)

- **C-2:** about 8 years' retention of anonymised payment and booking records. Recorded as provisional in `RETENTION.md`. It needs confirmation from the owner or an accountant.
- **C-4:** the 7-day hold on raw transcripts. The schema supports any period (`transcriptExpiresAt`); the value lives in config and code, not the schema.
- **OD-08 (GST):** the schema stores amounts and fees in paise, with no tax breakdown yet. Adding GST columns later is an additive migration.
- Index usefulness is designed but has not been measured with EXPLAIN on realistic data (Phase 11).

## Not verified

- CI has not run: nothing has been pushed.
- The migration has not been applied to Neon. Apply it with `DIRECT_URL` set before the first deploy (Phase 11), after rotating the Neon password.
- `npm audit` (with or without `--omit=dev`) reports 3 high-severity advisories: a ReDoS in `effect` ≤ 3.22.0 (GHSA-7589-6fvf-x4pw), reached through `prisma` → `@prisma/config` → `effect@3.20.0`. `--omit=dev` still lists it because `@prisma/client` declares `prisma` as a peer dependency. `npm ls effect` shows only the CLI path, and nothing in `@prisma/client`, `@prisma/adapter-pg` or the generated client imports `effect`. So the app does not load it at runtime. The suggested `npm audit fix --force` would downgrade to Prisma 6, so it is not applied. Re-check when Prisma releases an update.
