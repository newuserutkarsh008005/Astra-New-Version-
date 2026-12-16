# 0009 — Booking writes under one advisory lock, expiry by sweep-on-write until pg-boss

- **Status:** Accepted on 2026-12-14 under authority the project owner delegated in chat. Marked for the owner's re-review.
- **Date:** 2026-12-14
- **Decision owner:** Project owner (D-17, D-18, D-20, D-21), implemented in Phase 5

## Context

- ADR 0005 makes slots computed and puts the "one active booking per time range" invariant in the exclusion constraint `booking_no_overlap`. It also says stale holds must not block a customer while the expiry job is slow.
- §15 places pg-boss jobs in Phase 7 (ADR 0002: single process on Render free, woken by an external cron). Phase 5 still needs holds (D-20) and reschedule proposals (D-21) to expire on time.
- Several Phase 5 rules are not expressible as one constraint: a customer may hold one unpaid slot at a time; a blocked slot or day must not gain a booking; an admin block must not land on a booked slot; a configuration change must not race a reservation.
- The volume is tiny (about 3 sessions a day, one astrologer), so throughput is not a concern; correctness and simplicity are.

## Considered alternatives

1. **`SERIALIZABLE` transactions with retry.** Correct, but every write needs a retry loop and the failure mode (40001) surfaces under exactly the contention we test. Rejected for Phase 5.
2. **Row locks only.** There is no row to lock for a slot that has no booking yet (slots are computed). Rejected.
3. **Wait for pg-boss to expire holds.** Leaves slots blocked between job runs, and there is no worker until Phase 7. Rejected.
4. **One transaction-scoped advisory lock for every schedule write, with an expiry sweep at the start of each (selected).**

## Selected approach

- **One lock.** Every booking, block and configuration write runs in `withTransaction` (10 s timeout) and first takes `pg_advisory_xact_lock(ADVISORY_LOCK.BOOKING_SCHEDULE)`. Writes to the schedule are serialised; reads are not.
- **Sweep-on-write.** Inside that lock, before its own work, each write runs `sweepTx`:
  - `PENDING_PAYMENT` bookings whose `holdExpiresAt` has passed → `EXPIRED` (history reason `HOLD_EXPIRED`);
  - `CONFIRMED` bookings whose `proposalExpiresAt` has passed → `CANCELLED_BY_ASTROLOGER` with a 100 % refund (reason `PROPOSAL_EXPIRED`, actor `SYSTEM`, outbox `booking.cancelled`).
  Each step is a guarded `updateMany`, so a second run does nothing.
- **Maintenance trigger.** `POST /internal/maintenance/run` (header `x-maintenance-secret`, constant-time compare, 404 when `MAINTENANCE_CRON_SECRET` is unset, rate-limited) runs the same sweep under the same lock, for the external cron of ADR 0002. It stands in for the Phase 7 pg-boss schedule, which will call the same `runMaintenance()`.
- **Reads filter instead of sweeping.** Slot listing ignores holds and proposals whose expiry has passed even if the sweep has not run yet, so customers never see a stale hold as taken.
- **Constraint stays the backstop.** Under the lock the application check is authoritative; if it is ever bypassed, `booking_no_overlap` still raises `23P01` → 409 `SLOT_UNAVAILABLE`.
- **One unpaid hold per customer** is checked under the lock (409 `ACTIVE_HOLD_EXISTS` with the existing `bookingId`). It is a fairness rule, not a money invariant, so it has no database constraint; the lock makes the check race-free.
- **Chart lock pairing.** Reserve takes `FOR SHARE` on the referenced birth chart (tagged-template `$queryRaw`), pairing with the `FOR UPDATE` that chart deletion takes since Phase 4 (MODULES.md §2).
- **No module cycle.** `availability` needs booking occupancy to list free slots and to refuse blocks over bookings. The composition root injects an `occupancy` object built by `bookings` into `createAvailabilityService`, so `availability` never imports `bookings`.
- **No default price.** `AdminConfig.sessionPricePaise` has no default. Until an admin saves a configuration, slot listing and reservation answer 503 `CONFIG_MISSING`. A guessed price would be a business decision made by code.

## Reasons

- One lock makes every multi-step rule (blocks, holds, config, reschedules) simple to reason about and to test; at three slots a day, serialising writes costs nothing.
- Expiry works with no worker process, so Phase 5 is complete on its own and Phase 7 only adds a schedule.
- The exclusion constraint still guarantees the core invariant independently of application code.

## Consequences

- All schedule writes must use `scheduleTx`. A new write path that skips it loses the sweep and the lock; review for this.
- Lock hold time is bounded by the 10 s transaction timeout; no external calls run inside (CLAUDE.md). Payment-order creation (Phase 6) must happen outside the lock.
- If volume ever grows by orders of magnitude, the single lock becomes a bottleneck; split it per day then, with a new ADR.
- Astrologer and admin reads do not sweep, so they can show a hold as `PENDING_PAYMENT` a little after its expiry until the next write or maintenance run; the responses include `holdExpiresAt`.
- Tested in `test/modules/bookings/bookings.test.js`: ten concurrent reservations of one slot with exactly one winner, hold expiry freeing the slot, proposal expiry cancelling exactly once, and a reschedule racing a new reservation.
