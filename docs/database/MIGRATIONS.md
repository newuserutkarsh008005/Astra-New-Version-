# Migrations and transaction boundaries

Status: **Designed** (Phase 2). The migration commands below were run locally against PostgreSQL 14 on 2026-12-13/14. They have not yet been run against Neon.

## Migration strategy (ARCHITECTURE.md §5.6)

- All schema changes go through Prisma migrations in `prisma/migrations/`. `db push` is never used against a shared or production database.
- **Raw SQL.** Constraints that Prisma cannot express are hand-written in the migration SQL: CHECKs, the `booking_no_overlap` exclusion constraint, partial unique indexes and triggers. Create the migration with `prisma migrate dev --create-only`, add the SQL, then apply it. Every raw constraint is listed in [DATA-DICTIONARY.md](DATA-DICTIONARY.md#raw-constraints), because `schema.prisma` does not show them.
- **Connections.** Migrations use `DIRECT_URL` (Neon's non-pooled endpoint) and fall back to `DATABASE_URL` (`prisma.config.js`). The app uses the pooled `DATABASE_URL`.
- **No drift.** `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` must report no difference. CI runs it after applying the migrations to an empty database.
- **Extensions.** None are required. The exclusion constraint uses the built-in multirange GiST operator class, not `btree_gist` (ADR 0005).
- **pg-boss** owns its own `pgboss` schema (Phase 4). Prisma migrations never touch it.
- **Applied migrations are immutable.** Before the first production deploy, `20261213171607_init` may still be edited, as long as every local database is recreated afterwards. Once it has been applied to Neon, all changes go in new migrations.
- **Destructive changes** (drop or rename a column, change a type, add NOT NULL to a populated table, build a large index) use expand → backfill → contract across separate migrations. Each needs a written rollback note, added below.
- **Production runs.** The person deploying reviews `migrate status` and the pending SQL before running `npm run db:migrate`. The deploy runbook comes in Phase 11.

## Transaction boundaries

`withTransaction(prisma, fn, options)` (`src/database/prisma.js`) wraps every multi-step invariant:

- `maxWait` 2 s and `timeout` 5 s by default. The connection also has a 10 s `statement_timeout`.
- It retries serialization failures and deadlocks (`40001`, `40P01`) up to 2 times. It never retries constraint violations.
- No HTTP or provider call (Razorpay, Google, AI, email) ever runs inside `fn`. Side effects go to the `outbox_events` table in the same transaction, and a job dispatches them (Phase 4).

| Workflow (phase) | One transaction contains | Database backstop |
| --- | --- | --- |
| Reserve a slot (5) | Config-version check, booking insert in `PENDING_PAYMENT` with `holdExpiresAt`, status history | `booking_no_overlap` exclusion (23P01 → SLOT_UNAVAILABLE) |
| Verify a payment or webhook (6) | Webhook-event insert, payment `CREATED`→`CAPTURED`, booking → `CONFIRMED`, credit grant or use, outbox row | Unique `(provider, eventId)`; unique Razorpay ids; one ledger grant per purchase or use per booking |
| Expire holds (5) | Guarded update `PENDING_PAYMENT` → `EXPIRED` where the hold has passed | The status guard plus a count check; an expired row leaves the exclusion |
| Refund (6) | Refund insert, booking cancellation, credit return, outbox row | `refunds_total_guard` trigger (locks the payment); unique idempotency key |
| Spend a credit (6) | Ledger insert | `credit_ledger_apply` keeps the balance ≥ 0; the ledger is append-only |
| Reschedule (5) | Proposal fields on the booking, then accept or decline | The exclusion covers the proposed range while a proposal is open |
| Account deletion (3/12) | Cancel upcoming bookings, lapse credits, anonymise the user (D-29, D-30) | FK `Restrict` stops a user with financial history from being hard-deleted |

The concurrency tests in `test/database/integrity.test.js` prove the backstops directly. Ten parallel reservations of one slot give exactly one success. Concurrent refunds never exceed the payment. Concurrent spends of the last credit give exactly one success.

## Rollback notes

None yet. The only migration is the initial one.
