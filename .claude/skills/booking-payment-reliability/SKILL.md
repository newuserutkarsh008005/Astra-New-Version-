---
name: booking-payment-reliability
description: Reliability rules for ASTRA slot reservation, bookings, Razorpay payments, webhooks, refunds, reconciliation and commissions. Use when implementing or changing booking/payment/refund state machines, slot reservation, payment verification, webhook handling, the transactional outbox, reconciliation jobs, refund recovery, or race-condition tests.
---

# Booking and Payment Reliability (ASTRA)

## Purpose and activation
Booking and money flows must stay correct under concurrency, duplicate or out-of-order provider events, crashes and provider outages. Activate for Phase 5 (booking), Phase 6 (payments and refunds) and any later change that touches booking, payment, refund, commission or outbox code.

Reference: ARCHITECTURE.md §5.4 (invariants), §6.2–6.3, §8.1, §12.3, Phases 5–6.

## ASTRA-specific rules

### Explicit state machines
1. Booking, Payment and Refund each have an enum status and **one** transition table in the owning service, for example:
   - Booking: `PENDING_PAYMENT → CONFIRMED → COMPLETED`; `PENDING_PAYMENT → EXPIRED | CANCELLED`; `CONFIRMED → CANCELLED | RESCHEDULED`.
   - Payment: `CREATED → AUTHORIZED → CAPTURED`; `CREATED/AUTHORIZED → FAILED`; `CAPTURED → PARTIALLY_REFUNDED → REFUNDED`.
   - Refund: `REQUESTED → PROCESSING → PROCESSED | FAILED`, with `FAILED → PROCESSING` retry.
   These are illustrative. The final states are defined in Phase 0/2 and documented. Never assign `status` outside the transition function.
2. Every transition is a guarded update (`WHERE id = ? AND status IN (allowed from-states)`) inside a transaction, writes a status-history row (actor, reason, source event ID), and treats a zero-row update as "already transitioned or conflict". It does not blindly overwrite.
3. Terminal states are never left except through a defined compensating flow (for example a refund).

### Atomic slot reservation
4. Reservation = create the `PENDING_PAYMENT` booking plus hold the slot in **one transaction**, protected by a database constraint (see `postgres-prisma-engineering`, rule 8). The hold has an `expiresAt`.
5. Expiry runs as a pg-boss job plus a periodic sweeper (`status = PENDING_PAYMENT AND expiresAt < now()`), never an in-memory timer. Expiry uses the same guarded transition, so it cannot override a payment that just succeeded.
6. **Late payment on an expired booking:** if the slot is still free, re-confirm. Otherwise mark for automatic refund. The rule is decided in Phase 0 and implemented deterministically.

### Payments (Razorpay)
7. Never trust a frontend "payment success" claim. Confirm only after backend signature verification (`order_id|payment_id`, HMAC-SHA256 with the key secret) **and/or** a verified webhook. Then check that the amount, currency and order match the booking.
8. Webhooks: verify `X-Razorpay-Signature` against the **raw body** with the webhook secret, using a constant-time comparison. Reject before parsing or acting.
9. **Duplicate webhook protection:** insert `WebhookEvent(provider, eventId, …)` with a unique constraint as the first step of the processing transaction. A unique violation means the event was already handled: return 2xx and do nothing else. Webhooks are assumed to arrive more than once, late and out of order (§6.3).
10. Respond to the webhook quickly: verify, persist the event, apply the state transition in a short transaction (or enqueue it), and return 2xx. No outbound provider calls inside the request transaction.
11. The payment's amount and currency come from the server-side booking snapshot, never from the client.

### Transactional outbox
12. Any external side effect caused by a state change (meeting creation, notification, refund API call, commission posting) is written as an `Outbox` row **in the same transaction** as the state change. A pg-boss job or relay publishes and executes it. Each effect has an idempotency key so re-execution is harmless.
13. Outbox rows track `status`, `attempts`, `lastError`, `availableAt` and `processedAt`. Stuck or failed rows are visible and can be retried manually.

### Reconciliation and refund recovery
14. A scheduled reconciliation job queries Razorpay for payments and refunds in uncertain states (`CREATED` or `AUTHORIZED` older than a threshold, `PROCESSING` refunds) and applies the provider truth through the same transition functions.
15. Refunds: create the `Refund` row (`REQUESTED`) plus an outbox entry in one transaction. The worker calls the provider with an idempotency reference, then records the provider refund ID. On timeout or unknown outcome, **do not blindly re-issue**: reconcile by querying the provider first. The sum of refunds must never exceed the captured amount (enforced in the transaction).
16. Commission and earnings are computed from the captured amount with documented rounding, and recorded once per booking (unique constraint).

## Workflow
1. Write or update the state diagram and transition table in `docs/` before coding.
2. Identify invariants and their database enforcement (uniques, checks, partial indexes).
3. Implement transition functions (pure validation plus guarded update plus history row plus outbox row).
4. Implement adapters (`integrations/razorpay`) with normalized errors: retryable vs permanent vs unknown-outcome.
5. Implement webhook, reconciliation, expiry and outbox workers (see `background-jobs-reliability`).
6. Write race-condition and duplicate-delivery tests before declaring done.

## Design patterns
- Guarded update with a row-count check; insert-first idempotency with a unique key; transactional outbox; reconciliation as the source of eventual truth; amounts in integer paise (if that is the Phase 2 decision) plus currency.
- Separate **intent** (booking or refund requested) from **provider outcome** (payment captured, refund processed). Never infer the outcome from a lack of errors.

## Common mistakes to avoid
- Confirming a booking from the client callback alone.
- Calling Razorpay inside a Prisma transaction.
- Parsing JSON before signature verification.
- Processing webhooks without an event-ID unique constraint, or deduplicating in memory.
- `setTimeout` for reservation expiry.
- Expiry and payment confirmation racing with unguarded updates (confirmed booking becomes expired, or the reverse).
- Re-sending a refund request after a timeout without checking the provider.
- Float arithmetic on amounts.

## Security considerations
- Razorpay key secret and webhook secret only in env. Never returned to clients or logged.
- Log provider IDs and booking IDs, not card or UPI details or full payloads.
- Only the booking owner can create or cancel their booking. Refund initiation is restricted per the permission matrix and audited.
- Webhook endpoints have no auth middleware but **must** verify signatures. Rate-limit them sensibly.

## Testing requirements (concurrency is mandatory)
- 50 concurrent reservation attempts for one slot → exactly one booking holds it (§12.4).
- 100 duplicate deliveries of the same webhook → one state change, one history row, one outbox effect.
- Out-of-order webhooks (for example `refund.processed` before `payment.captured`) converge to the correct state.
- Expiry versus payment confirmation racing; cancellation versus payment confirmation racing.
- Refund retry after a provider timeout does not double-refund. The refund-sum constraint holds.
- Reconciliation fixes a payment stuck in `CREATED` when the provider reports it captured.
- Signature tests: a tampered body or wrong secret is rejected.
- Run these against real PostgreSQL with parallel connections, not mocks.

## Definition of done
- Phase 5/6 acceptance criteria are met with executed test evidence: no double booking, duplicate webhooks have no duplicate effect, failure recovery is deterministic, refunds reconcile, and booking and payment states stay consistent.

## Documentation requirements
- State diagrams and transition tables, the webhook event catalogue, outbox effect types, the reconciliation schedule and thresholds, refund and late-payment policy, and commission rounding rules, under `docs/` (for example `docs/architecture/payments.md`). Update them when any transition changes.
