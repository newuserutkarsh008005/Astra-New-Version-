# ADR 0016 — Multiple services per astrologer

Status: Accepted (2026-12-17)

## Context
The owner astrologer wants to offer several consultation types (for example a career reading or a short follow-up), each with its own name, duration and price. Until now every booking used the single price from AdminConfig.

## Decision
- New `Service` table (owner: astrologers module): name, description, durationMinutes (15–480), pricePaise (> 0), currency, active. CHECK constraints enforce the ranges.
- Only the owner astrologer (first `ASTROLOGER_EMAILS` entry with the ASTROLOGER role) can create, edit or deactivate services. DELETE deactivates; rows are never removed, so bookings can always point to them (FK ON DELETE RESTRICT).
- `POST /bookings` takes an optional `serviceId`. Inside the existing reservation transaction the service row is read `FOR SHARE`. It must exist (404), be active (409 `SERVICE_INACTIVE`) and fit in the configured slot (400).
- The booking stores a snapshot: `serviceId`, `serviceName`, `serviceDurationMinutes`, and the service price in `pricePaise`/`currency`. A CHECK keeps the three service fields all set or all null. Later edits never change existing bookings.
- Slots stay one fixed length from AdminConfig. A service shorter than the slot still occupies the whole slot, so the `booking_no_overlap` exclusion constraint is unchanged and remains the concurrency guarantee.

## Consequences
- Bookings without a service keep working with the config price.
- Variable-length slots per service are out of scope; they would need a change to slot generation.
- Test evidence: test/modules/astrologers/services.test.js (CRUD and access, snapshot, inactive/unknown/too-long, 50 concurrent reservations → exactly one, DB checks).
