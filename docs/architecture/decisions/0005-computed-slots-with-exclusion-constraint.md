# 0005 — Computed slots; one active booking per time range enforced by an exclusion constraint

- **Status:** Accepted on 2026-12-13 under authority the project owner delegated in chat. Marked for the owner's re-review.
- **Date:** 2026-12-13
- **Decision owner:** Project owner (D-17, D-18, D-20, D-21), implemented in Phase 2

## Context

- ARCHITECTURE.md §5.3C leaves the slot model open: dynamic, persisted or hybrid. The skill `postgres-prisma-engineering` requires that "one active booking per slot" holds under concurrency, whichever model is chosen.
- Scope (ADR 0004): one astrologer, three fixed 1-hour slots a day at 14:00, 16:00 and 18:00 IST (D-17), bookable from day +2 to day +30 (D-18). The admin can block a day or a single slot.
- A booking holds its slot for 10 minutes while payment is pending (D-20). A reschedule proposal holds the proposed slot until it is accepted, rejected or expires (D-21, D-22).

## Considered alternatives

1. **Persisted slot rows** (a `slots` table generated ahead of time, booked with a conditional update). Needs a generator job, backfill when the schedule changes, and cleanup. With three slots a day it buys nothing. Rejected.
2. **Application check, then insert.** Has a race window. Rejected.
3. **Computed slots plus a database exclusion constraint (selected).**

## Selected approach

- Slots are computed from the active `admin_configs` row (slot times, window, hold minutes) minus active `slot_blocks` and active bookings. They are never stored.
- `bookings` has the exclusion constraint `booking_no_overlap` (hand-written in the init migration):
  - key: `tstzmultirange([startsAt, endsAt), [proposedStartsAt, proposedEndsAt))`, so an open reschedule proposal holds its slot as well as the current one;
  - operator `&&` with a GiST index;
  - applies only while the status is not `EXPIRED` or one of the three `CANCELLED_*` states.
- Ranges are half-open (`[)`), so back-to-back bookings are allowed.
- A violation raises SQLSTATE `23P01`. `src/database/errors.js` maps it to the domain error `SLOT_UNAVAILABLE` (HTTP 409), never a 500.
- `btree_gist` is **not** needed: with one astrologer there is no scalar equality column in the key. Multiranges need PostgreSQL 14 or later; Neon and the local cluster run 14+.

## Reasons

- The database guarantees the invariant whatever the application does; concurrent requests resolve to exactly one winner.
- No slot table to generate, migrate or clean up.
- An expired hold frees the slot by a status change only; the expiry job does not delete rows.

## Consequences

- Prisma cannot express the constraint. It lives in the migration's raw section and is listed in `docs/database/DATA-DICTIONARY.md` §Raw constraints. A later migration must not drop it without a new ADR.
- Tested in `test/database/integrity.test.js` ("bookings — exclusion constraint"), including 10 concurrent reservations of one slot with exactly one success.
- Rows whose hold has expired keep the slot until the expiry job marks them `EXPIRED`. The booking service must expire stale holds for the requested range inside the reservation transaction (Phase 5), so a slow job never blocks a customer.

## Amendment — 2026-12-14: serialise reservations with an advisory lock

- **Finding (Phase 3 test runs):** the 10-way concurrency test failed intermittently with 0 winners. The PostgreSQL log showed `deadlock detected` between concurrent INSERTs into `bookings` "while checking exclusion constraint". This is known PostgreSQL behaviour: each insert waits on the other's uncommitted row. `withTransaction` retries `40P01`, but the retries raced again and ended in deadlocks, statement timeouts or transaction timeouts. No contender won, and the errors mapped to `CONCURRENT_UPDATE`, not `SLOT_UNAVAILABLE`.
- **Decision:** every transaction that creates a booking or changes its time range (reserve, propose or accept a reschedule, re-activate) first calls `lockForTransaction(tx, ADVISORY_LOCK.BOOKING_SCHEDULE)` from `src/database/locks.js`. That is `pg_advisory_xact_lock` on a fixed key, released automatically at commit or rollback. Contenders queue, so the constraint check only sees committed rows: one wins and the rest get `23P01` → `SLOT_UNAVAILABLE`.
- **Why one key and not one per slot:** a booking can hold two ranges at once (current plus proposed slot), so per-slot keys would need ordered multi-key locking. With one astrologer and three slots a day, one key costs nothing measurable.
- **The exclusion constraint stays** as the guarantee; the lock only makes contention resolve cleanly. A writer that forgets the lock is still safe, but may fail with `CONCURRENT_UPDATE`.
- **Evidence:** `test/database/integrity.test.js` ("lets exactly one of ten concurrent reservations of a slot succeed", "holds the booking-schedule lock until the holding transaction ends"). The file passed 8 runs out of 8 on 2026-12-14.
- **Revisit:** with more astrologers, use a key per astrologer.

## Revisit conditions

- More than one astrologer (ADR 0004 reversed): add `astrologerId` to the key, which needs `btree_gist`; check that the hosting database offers it.
- Variable-length or very many slots per day.
