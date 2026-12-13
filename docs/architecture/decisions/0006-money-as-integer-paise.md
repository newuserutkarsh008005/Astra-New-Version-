# 0006 — Money as integer paise with an ISO currency code

- **Status:** Accepted on 2026-12-13 under authority the project owner delegated in chat. Marked for the owner's re-review.
- **Date:** 2026-12-13
- **Decision owner:** Project owner (D-11), implemented in Phase 2

## Context

- ARCHITECTURE.md §5 and the skill `postgres-prisma-engineering` require that money is never a float and that the representation is decided in Phase 2 with an ADR.
- Razorpay sends and accepts amounts as integers in the smallest currency unit (paise for INR).
- D-11: store money in paise and times in UTC. D-07 refund tiers (100 %, 50 %, 0 %) and the payment-fee deduction need defined rounding.

## Considered alternatives

1. **`Decimal(12,2)` rupees.** Exact, but every Razorpay call converts and every JavaScript use goes through a decimal library. Rejected.
2. **`Float`.** Inexact. Rejected.
3. **Integer minor units (selected).**

## Selected approach

- Every amount column is `Int` and named `…Paise` (`pricePaise`, `amountPaise`, `feePaise`, `feeTaxPaise`, `taxPaise`, refund snapshot fields). A 32-bit integer holds up to ₹2.1 crore per amount, far above any single consultation, pack or refund.
- Every table that holds an amount has a `currency` text column (CHECK `^[A-Z]{3}$`, default `INR`).
- CHECK constraints: prices and fees `>= 0`; payment and refund amounts `> 0`; refund percent between 0 and 100.
- Sums are computed in SQL (`BIGINT`), for example the refund-total trigger.
- **Rounding rule for percentages:** `floor(base × percent / 100)` in integer arithmetic, so a refund never exceeds the exact share. The refund service (Phase 6) implements and tests this.
- Prices are snapshotted onto `bookings` and `pack_purchases` at purchase time, so later price changes do not alter history.
- Tax: `taxPaise` is reserved and defaults to 0 until OD-08 (GST treatment) is decided.

## Reasons

- Matches Razorpay exactly, with no conversion and no rounding at the boundary.
- Integer arithmetic in JavaScript is exact below 2^53.

## Consequences

- API responses expose amounts in paise with the currency code (documented in `docs/api/CONVENTIONS.md` when the first money endpoint is built).
- A currency other than INR would need a per-currency exponent; not in scope.

## Revisit conditions

- Amounts above ₹2 crore (switch the column to `BigInt`), or multi-currency support.
