# 0004 — One owner-astrologer: no marketplace, onboarding, commission or payouts

- **Status:** Accepted on 2026-12-13 under authority the project owner delegated in chat ("giving you full authority"). Marked for the owner's re-review; reopen with a new ADR if they disagree.
- **Date:** 2026-12-13
- **Decision owner:** Project owner (D-08, D-14, D-16, D-17)

## Context

- ARCHITECTURE.md §1.2, §4 and §5.3 (B, D, J) describe a platform for many astrologers, with:
  - astrologer onboarding and verification;
  - commission on each booking;
  - an earnings ledger and payouts;
  - subscriptions.
- The owner decided that ASTRA has **one astrologer, permanently, and that astrologer is the owner** (D-08). Roles come from environment allow-lists (D-14). Packs replace subscriptions (D-16).
- The owner's schedule (Q21): three 1-hour slots a day, 14–15, 16–17 and 18–19 IST, bookable from day + 2 to day + 30 (D-09, D-17, D-18).

## Considered alternatives

1. **Build the marketplace as ARCHITECTURE.md describes, with one astrologer using it.** Many modules, tables and tests that nobody uses; commission and payout logic with no counterpart. Rejected.
2. **Single astrologer now, but keep `astrologerId` everywhere and a hidden onboarding path for later.** Some future-proofing, but it carries code and tests for a scenario the owner says will not happen. Rejected, except for the cheap part below.
3. **Single owner-astrologer as a fixed scope (selected).**

## Selected approach

- Exactly one astrologer, identified through the astrologer allow-list (D-14). The owner may also be the admin.
- **Removed from scope:**
  - astrologer registration, onboarding, verification and profiles beyond what the booking pages show;
  - astrologer search, ranking and reviews comparing astrologers;
  - commission, the earnings ledger and payouts;
  - subscriptions.
- **Kept:** revenue and refund reports derived from payment and refund records (R-REV-RPT-1).
- **Scheduling** is a fixed template: three daily slots in IST, from day + 2 to day + 30, with admin-managed blocked dates. One slot holds one booking.
- **Cheap future-proofing only:** bookings and consultations may still reference the astrologer's user id, because it costs nothing and keeps the data model honest. No code paths exist for a second astrologer.
- Packs (D-16): N sessions for ₹X; credits never expire; one credit pays for one session.

## Reasons

- Matches the actual business.
- Removes whole modules (onboarding, commissions, payouts) and their correctness risks.
- Capacity becomes small and predictable: at most 3 sessions a day, about 93 a month (CAPACITY-REQUIREMENTS.md).
- Concurrency risk concentrates on one point, many customers trying to book the same few slots, which the slot hold and exclusion constraint handle.

## Consequences

- Adding a second astrologer later would be a new project phase with its own ADR: schema changes, onboarding, per-astrologer availability and probably commission.
- Never-expiring pack credits are an open-ended liability (FREE-TIER-CONSTRAINTS.md §10). What happens to a credit on cancellation is still open (OD-26).
- Revenue is fixed by the slot count; growth means raising prices or adding slots, not adding astrologers.
- **ARCHITECTURE.md changes needed when this record is accepted:**
  - §1.2 and §5.3 B, D, J: mark the multi-astrologer, onboarding, commission, payout and subscription parts out of scope;
  - §4 and §4.1: drop or shrink the matching modules and their ownership entries.

## Revisit conditions

- The owner decides to add another astrologer.
- The owner wants subscriptions instead of, or as well as, packs.
- Demand regularly exceeds three slots a day and the owner wants a different schedule model.
