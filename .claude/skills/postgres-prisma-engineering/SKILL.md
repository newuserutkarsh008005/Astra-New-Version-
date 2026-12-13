---
name: postgres-prisma-engineering
description: PostgreSQL and Prisma rules for ASTRA. Use when designing or changing Prisma models, relations, enums, constraints, indexes, migrations or raw SQL, writing transactions, handling booking concurrency or money columns, or defining data retention, deletion and privacy behaviour.
---

# PostgreSQL and Prisma Engineering (ASTRA)

## Purpose and activation
PostgreSQL is the source of truth (§5.1). This skill protects relational integrity, financial correctness and safe migrations. Activate for any change under `prisma/`, any `$transaction`, `$queryRaw` or `$executeRaw`, any new query on a hot path, and any data retention or deletion work.

Reference: ARCHITECTURE.md §5 (database architecture, invariants §5.4, indexing §5.5, migrations §5.6), §10.2–10.3 (privacy).

## ASTRA-specific rules

### Relational integrity and normalization
1. The schema is designed fresh in Phase 2. The old ASTRA schema is input for requirements only.
2. Before adding a model, search `schema.prisma` for an existing model that already covers the concept. Never create parallel models (for example a second astrologer identity table: astrologers are a `User` plus an `AstrologerProfile`, §5.3B).
3. Normalize transactional data (at least 3NF). Copy a value only when it is a deliberate **snapshot** (for example the price and service name on a booking at purchase time) and document why.
4. Every relation has a foreign key with an explicit `onDelete` (`Restrict` by default for financial and consultation history, `Cascade` only for true child data such as tokens or segments). Document deletion rules (Phase 2 acceptance).
5. Every model has exactly one owning module (§4.1).

### Constraints for business invariants (§5.4)
6. Enforce invariants in the database wherever possible, not only in application code:
   - `@unique` / `@@unique` for identity (normalized email; `(provider, providerAccountId)`), provider IDs (`razorpayOrderId`, `razorpayPaymentId`, webhook `(provider, eventId)`) and one-to-one links (one consultation per booking).
   - Partial unique indexes and exclusion constraints (not expressible in Prisma schema) go in hand-edited migration SQL. Create the migration with `prisma migrate dev --create-only`, edit it, and record the constraint in the schema docs, because Prisma will not show it.
   - `CHECK` constraints for non-negative amounts, `endsAt > startsAt`, and valid ranges.
7. Status columns are Prisma enums. Every transition is defined in a state machine in the owning service (see `booking-payment-reliability`).

### Booking concurrency
8. The slot model (dynamic, persisted or hybrid, §5.3C) is decided in Phase 2 with an ADR. Whatever is chosen, "one active booking per slot" must hold under concurrency:
   - Persisted slots: a partial unique index on the active reservation per slot (for example `UNIQUE (slot_id) WHERE status IN ('HELD','CONFIRMED')`), or a conditional `UPDATE slot SET status='HELD' WHERE id=$1 AND status='AVAILABLE'` that checks the affected row count.
   - Dynamic slots: an exclusion constraint on `(astrologer_id, tstzrange(starts_at, ends_at))` for active bookings using `btree_gist`. Verify that the extension is available on the chosen free-tier database first.
9. Handle constraint violations (Prisma `P2002` and raw `23505` / `23P01`) as a domain "slot unavailable" error, not a 500.

### Financial integrity
10. Money is never a float. Decide in Phase 2 (and record an ADR) between integer minor units (`Int`/`BigInt` paise, the recommended choice since Razorpay uses paise) and `Decimal`. Store `currency` next to every amount.
11. Payments, refunds, commissions and payouts are append-friendly and auditable: keep status history tables (for example `BookingStatusHistory`), never hard-delete financial rows, and keep the provider IDs.
12. Totals, such as refunded amounts, are checked against the source payment inside the same transaction that creates the refund.

### Timestamps and time zones
13. Store timestamps in UTC (`timestamptz` via `@db.Timestamptz`). Store the user and astrologer IANA time zone explicitly where slot generation needs it.

### Index design
14. Add an index only for a query that exists or is specified in the current phase. Write the query next to the index in `docs/database/indexes.md`. Use composite indexes in the column order of the WHERE and ORDER BY (for example `(astrologerId, startsAt)`, `(status, expiresAt)` for the expiry sweeper). Verify with `EXPLAIN (ANALYZE, BUFFERS)` on realistic data. Remove unused indexes.

### Migration safety (§5.6)
15. All schema changes go through Prisma migrations. Never use `db push` against shared or production databases. Never edit a migration that has been applied outside your machine.
16. Destructive or locking changes (drop or rename a column, add `NOT NULL` to a populated table, change a type, build a large index) use expand → backfill → contract across separate migrations, with a written rollback plan.
17. Migrations must apply cleanly to an empty database (Phase 2 acceptance) and stay consistent with `schema.prisma` (`prisma migrate diff` shows no drift).
18. Use a direct (non-pooled) connection URL for migrations if the provider puts a pooler in front of the database (`directUrl`).
19. pg-boss manages its own schema. Prisma migrations must not create, alter or drop it.

### Retention and privacy
20. Classify sensitive data (birth details, transcripts, recordings, AI insights, provider tokens) per model. Define retention and deletion or anonymization rules before production (§5.2).
21. Large files (audio, PDF) are never stored in PostgreSQL. Store the object key, provider, size, MIME type, checksum, owner, status, access policy and retention date.
22. Provider OAuth tokens and similar credentials are encrypted at the application level before storage.

## Workflow
1. Write down the access patterns (queries, filters, sort order, cardinality) and the invariants first.
2. Inspect `schema.prisma` and migrations for existing coverage.
3. Draft model changes with relations, `onDelete`, uniques, checks and indexes, each justified.
4. Generate the migration with `--create-only`, review the SQL, and add raw constraints if needed.
5. Apply it to a clean database and an existing local database, and run the integrity and concurrency tests.
6. Update the data dictionary, ER diagram and index document.

## Design patterns
- Interactive transactions (`prisma.$transaction(async (tx) => …)`) for multi-step invariants. Keep them short, with a `timeout`. **No HTTP or provider calls inside.**
- Conditional updates (`updateMany` with a status guard plus a `count` check) for state transitions, so concurrent transitions are detected.
- `SELECT … FOR UPDATE` (via `$queryRaw` in `tx`) only when a guarded update cannot express the rule.
- Use `Serializable` isolation selectively, with a bounded retry on serialization failure (`P2034` / `40001`).
- Snapshot columns for prices and names on bookings and invoices.

## Common mistakes to avoid
- Check-then-insert without a constraint (a race window).
- `Float` for money. Floating-point percentage maths for commissions without defined rounding.
- Indexing every column. Missing indexes on FK columns used in joins and filters.
- `onDelete: Cascade` from `User` that wipes payments or consultation history.
- Long transactions holding locks while awaiting external I/O.
- Editing applied migrations, or relying on `db push`.
- Assuming the free-tier database supports a given extension or connection count without checking.

## Security considerations
- Every query on customer-owned data is scoped by the owner ID derived from the authenticated principal, never from request input alone.
- `$queryRaw` uses tagged templates only. Never use `$queryRawUnsafe` with interpolated input.
- No real personal data in seeds or fixtures.
- The database user for the app has no superuser rights. Backups contain sensitive data and must be protected (§10.2).

## Testing requirements
- Integration tests against a real PostgreSQL instance (not mocks) for each constraint: duplicates rejected, FK violations rejected, check constraints enforced.
- Concurrency tests: N parallel attempts to reserve the same slot produce exactly one success.
- A migration test: apply all migrations to an empty database in CI.
- Money tests: rounding, refund totals never exceed the payment, commission sums reconcile.

## Definition of done
- Each model has an owner, documented relations and deletion rules. Invariants have database-level enforcement or a documented reason why not. Indexes are tied to queries. Migrations apply cleanly. Integrity and concurrency tests were run and pass.

## Documentation requirements
- `docs/database/`: ER diagram, data dictionary (including raw-SQL constraints Prisma does not show), index rationale, retention and deletion policy, and a migration and rollback note for any destructive change.
- An ADR for the slot model, the money representation and any extension dependency.
