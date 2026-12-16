# Phase 6 completion: payments, refunds, financial integrity

- **Date:** 2026-12-16
- **Status:** Tested on local PostgreSQL 16. Not yet verified against live Razorpay test mode, Neon or CI.

## Acceptance criteria
| Criterion | Evidence | Result |
|---|---|---|
| Duplicate webhooks do not duplicate financial effects | `test/modules/payments/payments.test.js`: 100 parallel deliveries of the same webhook produce 1 WebhookEvent, 1 history row and 1 outbox row; a duplicate `refund.processed` is a no-op | Met (locally) |
| Failed payment recovery is deterministic | `payment.failed` after capture is ignored; a lapsed hold is re-confirmed; a late capture with the slot taken produces exactly one `LATE_CAPTURE` refund | Met (locally) |
| Refunds can be reconciled | A refund timeout followed by reconcile finds the refund by receipt, with exactly one provider refund; `PROCESSING` refunds are re-queued only when the provider has no record | Met (locally) |
| Booking and payment states stay consistent | `applyCaptured` and `confirmPaidTx` run in one transaction; the trigger `refunds_total_guard` blocks over-refunding (concurrent admin refunds give 201 and 409) | Met (locally) |
| External API failures are recoverable | Stuck `CREATED` payments are reconciled after 15 minutes; unknown refund outcomes go to reconcile and are never re-sent blindly | Met (locally) |

## Tasks (§18 labels)
| Task | Status |
|---|---|
| Razorpay integration (adapter) | TESTED (fake adapter); live: NOT VERIFIED |
| Order creation, verification, webhook signature, idempotency | TESTED |
| Outbox, failure recovery, reconciliation, refunds | TESTED |
| Commission calculations | NOT IMPLEMENTED: not applicable (D-08, no commission) |

## Commands run
```
$ prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code   # astra_test: exit 0
$ TEST_DATABASE_URL=… node --test --test-concurrency=1 "test/**/*.test.js"
ℹ tests 224  ℹ pass 224  ℹ fail 0
```

## Open
- An end-to-end test payment in Razorpay test mode through a tunnel (pending `RAZORPAY_WEBHOOK_SECRET`).
- Moving refunds and reconcile to pg-boss jobs (Phase 7 worker).
