# Migrations and transaction boundaries

Status: **Designed** (Phase 2). The migration commands below were run locally against PostgreSQL 14 on 2026-12-13/14. They have not yet been run against Neon.

## Migration strategy (ARCHITECTURE.md §5.6)

- All schema changes go through Prisma migrations in `prisma/migrations/`. `db push` is never used against a shared or production database.
- **Raw SQL.** Constraints that Prisma cannot express are hand-written in the migration SQL: CHECKs, the `booking_no_overlap` exclusion constraint, partial unique indexes and triggers. Create the migration with `prisma migrate dev --create-only`, add the SQL, then apply it. Every raw constraint is listed in [DATA-DICTIONARY.md](DATA-DICTIONARY.md#raw-constraints), because `schema.prisma` does not show them.
- **Connections.** Migrations use `DIRECT_URL` (Neon's non-pooled endpoint) and fall back to `DATABASE_URL` (`prisma.config.js`). The app uses the pooled `DATABASE_URL`.
- **No drift.** `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` must report no difference. CI runs it after applying the migrations to an empty database.
- **Extensions.** None are required. The exclusion constraint uses the built-in multirange GiST operator class, not `btree_gist` (ADR 0005).
- **pg-boss** owns its own `pgboss` schema (first used in Phase 5 for reservation expiry). Prisma migrations never touch it.
- **Applied migrations are immutable.** Before the first production deploy, `20261213171607_init` may still be edited, as long as every local database is recreated afterwards. Once it has been applied to Neon, all changes go in new migrations.
- **Destructive changes** (drop or rename a column, change a type, add NOT NULL to a populated table, build a large index) use expand → backfill → contract across separate migrations. Each needs a written rollback note, added below.
- **Production runs.** The person deploying reviews `migrate status` and the pending SQL before running `npm run db:migrate`. The deploy runbook comes in Phase 10.

## Transaction boundaries

`withTransaction(prisma, fn, options)` (`src/database/prisma.js`) wraps every multi-step invariant:

- `maxWait` 2 s and `timeout` 5 s by default. The connection also has a 10 s `statement_timeout`.
- It retries serialization failures and deadlocks (`40001`, `40P01`) up to 2 times. It never retries constraint violations.
- Any transaction that writes a booking's time range takes the booking-schedule advisory lock (`src/database/locks.js`) first. Without it, concurrent inserts can deadlock inside the exclusion-constraint check and all fail (ADR 0005 amendment).
- No HTTP or provider call (Razorpay, Google, AI, email) ever runs inside `fn`. Side effects go to the `outbox_events` table in the same transaction, and a job dispatches them (outbox processing, Phase 6).

| Workflow (phase) | One transaction contains | Database backstop |
| --- | --- | --- |
| Reserve a slot (5) | `lockForTransaction(tx, ADVISORY_LOCK.BOOKING_SCHEDULE)` first (ADR 0005 amendment), config-version check, booking insert in `PENDING_PAYMENT` with `holdExpiresAt`, status history | `booking_no_overlap` exclusion (23P01 → SLOT_UNAVAILABLE) |
| Verify a payment or webhook (6) | Webhook-event insert, payment `CREATED`→`CAPTURED`, booking → `CONFIRMED`, credit grant or use, outbox row | Unique `(provider, eventId)`; unique Razorpay ids; one ledger grant per purchase or use per booking |
| Expire holds (5) | Guarded update `PENDING_PAYMENT` → `EXPIRED` where the hold has passed | The status guard plus a count check; an expired row leaves the exclusion |
| Refund (6) | Refund insert, booking cancellation, credit return, outbox row | `refunds_total_guard` trigger (locks the payment); unique idempotency key |
| Spend a credit (6) | Ledger insert | `credit_ledger_apply` keeps the balance ≥ 0; the ledger is append-only |
| Reschedule (5) | The booking-schedule lock first, then proposal fields on the booking, then accept or decline | The exclusion covers the proposed range while a proposal is open |
| Account deletion (6, after refunds exist) | Cancel upcoming bookings, lapse credits, anonymise the user (D-29, D-30) | FK `Restrict` stops a user with financial history from being hard-deleted |

The concurrency tests in `test/database/integrity.test.js` prove the backstops directly. Ten parallel reservations of one slot give exactly one success. Concurrent refunds never exceed the payment. Concurrent spends of the last credit give exactly one success.

## Rollback notes

### `20261213203101_oauth_state_nonce_binding` (Phase 3)

- **What it does.** Deletes every row in `oauth_states`, then adds `nonceHash` and `bindingHash` as `NOT NULL` columns.
- **Why the delete is safe.** OAuth states live for 10 minutes and are single use. A row created before this migration has no nonce or binding, so it could never complete the new login flow anyway. Nothing durable is lost: a user caught mid-login simply starts again. This is the reason the usual expand → backfill → contract sequence is not needed here.
- **Rollback.** `ALTER TABLE "oauth_states" DROP COLUMN "nonceHash", DROP COLUMN "bindingHash";`, then deploy code from before ADR 0008. Rolling back weakens login (no nonce or binding check), so do it only together with the code rollback.
- **Verified.** Applied locally to `astra_dev` and `astra_test` (PostgreSQL 14) on 2026-12-14. `prisma migrate diff` reports no drift. Not yet applied to Neon.
