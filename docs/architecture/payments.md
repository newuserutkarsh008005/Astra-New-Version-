# Payments and refunds (Phase 6)

Code: `src/modules/payments/`, adapter `src/integrations/razorpay/`. Decision: ADR 0010.

## State machines
- **Payment:** `CREATED → CAPTURED`. A failure is recorded as a `PaymentAttempt`; the payment stays `CREATED` so the customer can retry. An amount mismatch sets `amountMismatch=true` and the booking is not confirmed.
- **Refund:** `PENDING → PROCESSING → PROCESSED | FAILED`. `PROCESSING → PENDING` happens only when reconciliation proves Razorpay never saw the refund.
- **Booking**, through `bookings.confirmPaidTx`: `PENDING_PAYMENT → CONFIRMED`. A late capture gives `EXPIRED → CONFIRMED` when the slot is free; otherwise `REFUND_REQUIRED`.

## Endpoints
| Method | Path | Auth |
|---|---|---|
| POST | `/api/v1/payments/orders` `{bookingId}` | customer (owner) |
| POST | `/api/v1/payments/verify` `{orderId,paymentId,signature}` | customer (owner) |
| POST | `/api/v1/payments/webhooks/razorpay` | none; signature required, rate limited |
| GET/POST | `/api/v1/admin/payments/:paymentId/refunds` | admin, audited (`ADMIN_REFUND_OVERRIDE`) |

When Razorpay keys are absent, these return 503 `PAYMENTS_NOT_CONFIGURED`.

## Webhook events handled
`payment.captured`, `order.paid` → applyCaptured. `payment.failed` → attempt row, ignored if already captured. `refund.processed` / `refund.failed` → refund status, ignored if already final. Anything else is recorded and ignored.

## Refund amount
`max(0, floor(paid × percent / 100) − fee)`, in integer paise. The fee is `Payment.feePaise` from Razorpay (D-07, C-1). Tiers come from `AdminConfig`.

## Reconciliation (each maintenance run)
- `CREATED` payments older than 15 minutes: fetch the order's payments and apply any capture.
- `PROCESSING` refunds: match by provider id or receipt, record the status; with no match and no provider id, move back to `PENDING`.

## Logging
Only provider ids and booking ids are logged. Never secrets, card or UPI details, or payloads.
