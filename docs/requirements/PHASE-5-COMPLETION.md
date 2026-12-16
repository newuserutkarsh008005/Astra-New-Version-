# Phase 5 completion: availability and booking

Date: 2026-12-14. Status: **Tested** against local PostgreSQL 14. **Not verified** on Neon or in CI.

ASTRA has one owner-astrologer and one kind of session (ADR 0004). So the §15 tasks for a service catalog and for mapping astrologers to services do not apply. The price is one value, `AdminConfig.sessionPricePaise`, set by an admin. Phase 5 was built in that reduced form. **This reduction needs the owner's confirmation**, together with ADRs 0004, 0005 and 0009.

A booking cannot become `CONFIRMED` yet, because payment arrives in Phase 6. The lifecycle tests therefore insert confirmed bookings directly. Everything that happens after confirmation (cancel, reschedule, proposals) runs through the real service.

## Acceptance criteria (ARCHITECTURE.md §15, Phase 5)

| Criterion | Evidence | Result |
| --- | --- | --- |
| Double booking is prevented | Two layers. First, every write runs in one transaction under the advisory lock `BOOKING_SCHEDULE`, which also expires stale holds (ADR 0009). Second, the exclusion constraint `booking_no_overlap` acts as a backstop (ADR 0005), and its 23P01 error becomes 409 `SLOT_UNAVAILABLE`. `test/modules/bookings/bookings.test.js`: "gives a slot to exactly one of ten concurrent customers", "refuses a reschedule onto an occupied slot", "settles a race between a reschedule and a new reservation for the same slot", "creates, lists and removes blocks, and refuses to block a booked slot" (availability). | Met |
| Reservation expiry works | A hold lasts 10 minutes (D-20). It expires on the next booking write, or when `POST /internal/maintenance/run` is called. Reads ignore expired holds. Tests: "expires a hold after 10 minutes and gives the slot to someone else", "abandons a hold idempotently and frees the slot", "cancels with a full refund when a proposal expires unanswered, exactly once". | Met. In production the trigger depends on the external cron (ADR 0002), which has not been set up. |
| Timezone calculations are correct | Stored in UTC; the schedule is in the astrologer's IANA zone (`Asia/Kolkata`). `test/modules/availability/availability.test.js`: "converts IST wall-clock times to UTC and back", "handles a zone with daylight saving", "adds days across month and year ends", "lists slots only inside the booking window, in UTC". | Met |
| Booking state transitions are valid | One transition table in `src/modules/bookings/policy.js`. Every change is a guarded `updateMany`, and a missed guard gives 409. `test/modules/bookings/policy.test.js`: "covers every booking status, and terminal states allow nothing", "allows the Phase 5 transitions and refuses the rest", "assertTransition throws a 409 INVALID_STATUS_TRANSITION". `bookings.test.js`: "rejects cancelling a hold that is not confirmed", "refuses a customer reschedule within 24 h and of a non-confirmed booking". | Met for the Phase 5 transitions. `PENDING_PAYMENT → CONFIRMED` is in the table but used from Phase 6. |
| Race conditions are tested | Ten concurrent reservations of one slot; a reschedule racing a reservation; proposal expiry fired twice with one outbox row ("exactly once"). All run against real PostgreSQL. | Met |

## Tasks

| Task | Status (§18) | Where |
| --- | --- | --- |
| Service catalog | NOT IMPLEMENTED: not applicable (ADR 0004) | One kind of session. |
| Pricing | IMPLEMENTED AND VERIFIED | `AdminConfig.sessionPricePaise`, versioned, changed by `POST /admin/config` with a reason (audit event `CONFIG_CHANGED`). There is no default price: until an admin sets one, reads and reservations return 503 `CONFIG_MISSING`. Each booking stores a price snapshot. |
| Astrologer-service mapping | NOT IMPLEMENTED: not applicable (ADR 0004) | |
| Availability schedules | IMPLEMENTED AND VERIFIED | Weekly hours, slot length and booking window are part of the admin configuration (`src/modules/availability/`). |
| Timezone handling | IMPLEMENTED AND VERIFIED | `src/modules/availability/time.js`, using `Intl` only (no new dependency). |
| Exceptions and time off | IMPLEMENTED AND VERIFIED | `GET`/`POST`/`DELETE /availability/blocks` (astrologer or admin). Blocking a booked slot is refused with 409 `SLOT_HAS_BOOKINGS`. |
| Slot generation | IMPLEMENTED AND VERIFIED | Computed on request (ADR 0005); `GET /availability/slots` marks booked and blocked slots unavailable. Occupancy is passed in from bookings, so availability never imports bookings. |
| Slot reservation | IMPLEMENTED AND VERIFIED | `POST /bookings` creates a `PENDING_PAYMENT` hold for 10 minutes, with a birth-chart snapshot (the chart row is locked `FOR SHARE`) and an optional consent record. Each customer may have one open hold. |
| Booking creation | PARTIALLY IMPLEMENTED | The hold is the booking row. Confirmation needs payment (Phase 6). |
| Booking cancellation | IMPLEMENTED AND VERIFIED | Customer tiers: 100 % at 24 h or more before the start, 50 % from 2 h, 0 % under 2 h. Astrologer and admin cancellations refund in full. The admin must give a reason, and the action is audited. A `booking.cancelled` outbox row carries `refundPercent`. |
| Rescheduling | IMPLEMENTED AND VERIFIED | Customer: once, free, at least 24 h ahead, to a different free slot (D-21). Astrologer: a proposal the customer accepts or declines. A decline or an unanswered expiry becomes `CANCELLED_BY_ASTROLOGER` with a full refund. Expiry = min(start − 24 h, now + 24 h). |
| Expiry and recovery jobs | PARTIALLY IMPLEMENTED | The idempotent sweep runs inside every booking write, and an external trigger is available: `POST /internal/maintenance/run` (secret header; returns 404 when no secret is set). The pg-boss job comes in Phase 7 (ADR 0009). |
| Pack-credit bookings | BLOCKED | OD-26 (credit on cancellation) is open; packs are scheduled with Phase 6. |

## Deliverables

| Deliverable | Location |
| --- | --- |
| Service module | Not applicable (ADR 0004); the price lives in `AdminConfig` |
| Availability module and slot engine | `src/modules/availability/` (`service.js`, `time.js`, `routes.js`) |
| Booking module | `src/modules/bookings/` (`policy.js`, `service.js`, `occupancy.js`, `maintenance.js`, `routes.js`) |
| Concurrency tests | `test/modules/bookings/bookings.test.js` (23), `test/modules/bookings/policy.test.js` (8), `test/modules/availability/availability.test.js` (8) |
| Documentation | ADR 0009; `docs/api/CONVENTIONS.md` (Phase 5 error codes, booking pagination, the maintenance route and its rate limit); `docs/architecture/MODULES.md`; `docs/database/indexes.md` (Phase 5 queries mapped to indexes); `docs/security/permission-matrix.md`; `docs/security/audit-events.md` (`CONFIG_CHANGED`, `ADMIN_BOOKING_ACCESS`) |

Phase 5 added no npm dependency and no migration: the Phase 2 schema already had `bookings`, `slot_blocks`, `admin_configs`, `consent_records`, `outbox_events` and the exclusion constraint.

## Test runs (this session)

```
$ TEST_DATABASE_URL=postgresql://astra@localhost:5433/astra_test node --test --test-concurrency=1 "test/**/*.test.js"
ℹ tests 206  ℹ suites 48  ℹ pass 206  ℹ fail 0  ℹ cancelled 0  ℹ skipped 0   (exit 0)

$ prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
astra_dev, astra_test, astra_clean: exit 0 (no drift)
```

The suite includes `test/architecture/boundaries.test.js`. There is still no lint script.

## Deviations, each recorded in the ADR or doc named

- **No refund rows yet.** Cancellation records `refundPercent` on the outbox event. Phase 6 turns that into Razorpay refunds and deducts the fee that BUSINESS-WORKFLOWS.md §6 mentions.
- **A maintenance endpoint instead of a pg-boss job** until Phase 7 (ADR 0009). `MAINTENANCE_CRON_SECRET` is now required in production (`src/config/env.js`, at least 32 characters).
- **One open hold per customer.** This is an application check under the lock; there is no database constraint (ADR 0009).
- **No default price** (ADR 0009). The owner must set the configuration before anyone can book.
- **Idempotency-Key deferred to Phase 6.** Phase 5 writes are safe to repeat, as explained in `docs/api/CONVENTIONS.md`.
- **Astrologer and admin reads do not sweep.** They filter out expired holds instead, so a read never writes.
- **Consent withdrawal** is not built yet. Phase 5 only records consent at reservation.

## Open for Phase 6

- Create the Razorpay order **outside** the booking transaction and lock, then confirm the booking with a guarded `PENDING_PAYMENT → CONFIRMED` that checks `holdExpiresAt`. Handle a payment that arrives after the hold expired (refund it, or re-reserve if the slot is still free).
- Turn `booking.cancelled` outbox rows into refunds (consumers in Phase 7).
- Pack credits (OD-26).
- Check whether the proposal sweep needs an index on `(status, proposalExpiresAt)`, using `EXPLAIN`; see `docs/database/indexes.md`.

## Blocked or not verified

- **Needs the owner:** confirmation of the reduced scope and of ADR 0009. No admin configuration exists, and `ADMIN_EMAILS` and `ASTROLOGER_EMAILS` are empty, so a real deployment cannot take bookings yet.
- The external cron that calls the maintenance endpoint has not been set up.
- CI has not run, because nothing has been pushed. Nothing has been applied to Neon.
