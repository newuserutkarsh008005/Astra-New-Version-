# 0011: Consultations, Meet provisioning through maintenance, no recordings

- **Status:** Accepted on 2026-12-16 under authority the project owner delegated in chat. Marked for the owner's re-review.
- **Date:** 2026-12-16
- **Decision owner:** Project owner, implemented in Phase 7

## Context
- ADR 0003 dropped recording and server-side transcription: Meet runs without recording and the browser sends live transcript segments. The Phase 7 tasks in ARCHITECTURE.md §15 still list recording ingestion and recording storage.
- pg-boss is not installed yet. The external cron already calls `POST /internal/maintenance/run` (ADR 0002, 0010).
- The Meet event must sit on the owner astrologer's calendar (ADR 0004).

## Decision
1. **Provisioning.** `consultations.runMaintenance` reads confirmed, rescheduled and cancelled bookings and creates, patches or deletes a Calendar event with a Meet link. The event id is fixed per consultation (`astra` + the uuid hex), so a lost insert ends in a 409, then a read and reuse. Duplicate meetings cannot happen.
2. **No external call inside a transaction.** The Google call happens first. The result is then written with a guarded update.
3. **Meet status** is stored as `NOT_CONFIGURED`, `NOT_CONNECTED`, `UNAVAILABLE` (retried on the next run), `REJECTED` (needs the owner to reconnect) or `OK`.
4. **Owner Meet authorization** uses a stored, encrypted Google credential (ADR 0008 keys). The connect flow (the OAuth consent endpoint for Calendar scopes) is **Not started**. Until it exists, the status stays `NOT_CONNECTED`.
5. **Recordings are out of scope** (ADR 0003). The Phase 7 recording criteria are replaced by consent enforcement and transcript-segment intake.
6. **Scheduling** stays on the maintenance endpoint. The pg-boss worker is deferred again. The service functions are idempotent, so they can move to jobs without changes.

## Consequences
- Meet links appear only after a maintenance run (at most one cron interval late).
- The ARCHITECTURE.md Phase 7 recording criteria do not apply. This conflict is reported to the owner.
