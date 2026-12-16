# 0010: Razorpay payments, idempotent webhooks, and refunds driven by maintenance until pg-boss

- **Status:** Accepted on 2026-12-16 under authority the project owner delegated in chat. Marked for the owner's re-review.
- **Date:** 2026-12-16
- **Decision owner:** Project owner (D-07, D-08), implemented in Phase 6

## Context
- Phase 6 needs payment confirmation, refunds and reconciliation. The pg-boss worker arrives in Phase 7 (ADR 0002: one process on Render free, woken by an external cron).
- Webhooks arrive more than once, late and out of order. The checkout callback from the browser cannot be trusted on its own.
- Refund API calls can time out with an unknown outcome.

## Decision
1. **Confirmation.** A booking is confirmed only after (a) `POST /payments/verify` checks the HMAC of `order|payment` with the key secret and fetches the payment from Razorpay, or (b) a signed webhook arrives (HMAC of the raw body with the webhook secret, compared in constant time before parsing). Both paths go through `applyCaptured`. That function checks the order, the amount (server-side snapshot) and the currency, then calls `bookings.confirmPaidTx` in the same transaction.
2. **Webhook idempotency.** Inserting `WebhookEvent(provider,eventId)` is the first write of the processing transaction. A unique violation returns 2xx with `duplicate:true`. When the event-id header is missing, the HMAC of the body stands in for it. Payment and refund transitions are guarded updates, so distinct events for the same capture converge.
3. **Late capture.** If the hold has lapsed and the slot is still free, the booking is re-confirmed. Otherwise it stays `EXPIRED` and a `LATE_CAPTURE` refund is queued for the amount minus the fee (D-07), keyed `refund:<booking>:LATE_CAPTURE`.
4. **Refunds.** A refund row (`PENDING`) is created in a transaction. The DB trigger `refunds_total_guard` caps the sum at the captured amount. Then, outside any transaction: `PENDING → PROCESSING`, then a call to Razorpay with receipt `rf_<id>`. A rejection sets `FAILED`. An unknown outcome leaves the row `PROCESSING`. It is never re-sent blindly: reconciliation looks it up by provider id or receipt, and moves it back to `PENDING` only if Razorpay has no record of it.
5. **Cancellation refunds.** These are read from the `booking.cancelled` outbox rows, using the tier percentage stored on the booking.
6. **Scheduling.** Until Phase 7, `runMaintenance` (cancellations, then refunds, then reconcile) runs as a task of the existing `POST /internal/maintenance/run`. Reconcile checks `CREATED` payments older than 15 minutes and every `PROCESSING` refund.
7. **No commission** (D-08).

## Consequences
- Correctness does not depend on the timing of the cron. A missed run only delays refunds.
- In Phase 7 the same service functions move to pg-boss jobs without changing their logic.
- Razorpay test mode was used for development only. Live mode needs KYC (outside our control).
