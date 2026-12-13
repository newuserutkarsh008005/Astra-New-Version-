# ASTRA Backend — Business Workflows (Phase 0)

Status: **Draft for review** · Phase 0 deliverable · Last updated 2026-12-13

This document defines every major workflow. Each workflow gives:
- the actors;
- preconditions;
- steps;
- the states it moves through;
- failure handling;
- the decisions (D-xx) it implements, and any open item (OD-xx or C-x in [REQUIREMENTS.md](REQUIREMENTS.md) §6.2) that still affects it.

The state names are **proposed**. Phase 2 finalises them as Prisma enums.

Conventions:
- "Job" means a pg-boss job processed by the worker role (ARCHITECTURE.md §7; see ADR 0002 for how it runs on the free tier).
- "Outbox" means a transactional outbox row written in the same DB transaction as the state change, then relayed to a job.
- All times are stored in UTC. Rules stated in hours ("24 h before") compare UTC instants. Rules stated in days (booking window, slot times) use **IST calendar days**.
- "The astrologer" is the single owner-astrologer (D-08). "Admin" is anyone on the admin allow-list, which may be the same person (D-14).

---

## 1. Sign-in with Google (all roles)

Decisions D-04, D-14. ADR 0001 (proposed).

**Actors:** user, Google, ASTRA API.

**Steps:**
1. The client asks the API to start sign-in.
2. The API creates an OAuth state record holding a random `state`, a PKCE verifier and a short expiry (10 min), and returns the Google authorization URL.
   - Scopes: `openid email profile` only.
3. Google redirects to the callback with `code` and `state`.
4. The API consumes the state record once (single use), exchanges the code, and verifies the ID token: `aud`, `iss`, `exp`, and `email_verified`.
5. The API finds the user by Google `sub`.
   - If there is no match, it creates a new `User` and an empty customer profile.
   - It does **not** link to an existing user by email alone: emails can change hands.
6. **Roles.** The verified email is compared with the admin and astrologer allow-lists (environment configuration).
   - A match grants that role; the owner's email may be on both lists.
   - Every other user is a customer.
   - A role gained or lost since the last sign-in is written to the security audit log.
7. If the user is suspended or deleted, sign-in is refused and audited.
8. The API issues an ASTRA access token and refresh token, and records a session with the real IP and user agent.
9. **Refresh:** the API rotates the refresh token and re-checks the allow-lists. Presenting an already-rotated token revokes the whole token family and writes a security audit event.
10. **Logout:** revokes the current session. Logout-all revokes every session for the user.

**Failure handling:**

| Failure | Result |
| --- | --- |
| Invalid, expired or reused state | 400 response and an audit event |
| Google token endpoint unavailable | 503 response; the client retries |

**Not in scope:** passwords, email verification links, password reset. Account recovery is Google's account recovery.

---

## 2. Birth charts

Decision D-15.

1. A customer creates one or more birth charts. Each chart has:
   - name;
   - date of birth;
   - time of birth, or a flag saying it is unknown;
   - place of birth (text, plus coordinates and timezone if the client supplies them);
   - an optional label (for example "self" or "daughter").
2. The customer can edit or delete a chart.
   - A chart used by a booking that is still upcoming cannot be deleted.
   - A booking keeps a **snapshot** of the chart details it was made with, so a later edit does not change what the astrologer prepared from.
3. A booking cannot be reserved without choosing a chart (§4).
4. Birth details are personal data. They are never logged, and they are deleted with the account (§14).

---

## 3. Slots and blocking

Decisions D-17, D-18, D-19.

### Configuration (admin, audited)
- Daily slot times: `14:00–15:00`, `16:00–17:00` and `18:00–19:00` IST.
- Booking window: first bookable day = today (IST) + **2**; last bookable day = today (IST) + **30**.
- Hold length: 10 minutes (§4).

### Free-slot query
For each IST date in the window, and each configured slot time on that date, a slot is **free** when:
- it is not blocked (a block on the whole day or on that slot); and
- there is no active booking that overlaps it.
  - Active means `CONFIRMED`, or `PENDING_PAYMENT` with an unexpired hold.
  - An expired hold counts as free **in the query itself**, so a late expiry job never hides a slot.

Example: on 13 December (IST) the earliest bookable slot is 15 December 14:00 IST, and the latest is 12 January 18:00 IST.

### Invariant
No two active bookings overlap in time. This is enforced by a PostgreSQL exclusion constraint on the booking's time range (designed in Phase 2), not only by application code. It still holds if an admin later changes the slot times.

### Blocking
1. The astrologer or an admin blocks a date or a single slot, with an optional private note.
2. If the slot already has a confirmed booking, the block is **rejected** and the booking is listed. To free it, the astrologer cancels the booking explicitly (§6, 100 % refund less the fee).
3. Unblocking makes the slot free again if it is still inside the window.

### Configuration changes
Changing slot times or the window affects only the free-slot query. Existing bookings keep their own stored start and end times.

---

## 4. Booking

Decisions D-09, D-11, D-15, D-16, D-20.

The customer chooses a free slot, a birth chart and the consent choice (§9), then pays in one of two ways.

### 4.1 Pay with Razorpay (happy path)

```
Customer        API                         DB                       Razorpay
   │ reserve(slot, chart, consent, pay=razorpay)                        │
   │───────────────▶ tx: check window and block, insert Booking(PENDING_PAYMENT,
   │                 holdExpiresAt = now + 10 min, price snapshot (paise),
   │                 chart snapshot), ConsentRecord, status history
   │                 (exclusion constraint decides who wins a race)
   │                 commit ───────────────▶│                            │
   │                 createOrder(amount, receipt=bookingId) ───────────────▶│ (outside tx)
   │                 store order id on Payment(CREATED) ─▶│              │
   │◀── order id, key id, amount, holdExpiresAt                          │
   │ checkout in Razorpay ─────────────────────────────────────────────▶│
   │ POST verify(order, payment, signature) │                            │
   │───────────────▶ verify HMAC; tx: Payment CAPTURED (with fee),
   │                 Booking CONFIRMED, outbox(booking.confirmed)
   │                                          ◀── webhook payment.captured (may arrive first)
   │                 webhook: verify raw-body HMAC; insert WebhookEvent(unique id);
   │                 apply same idempotent transition (no-op if already confirmed)
```

**Steps:**
1. **Reserve.** In one transaction:
   - check that the slot date is inside the window (against the current IST date) and not blocked;
   - insert the booking in `PENDING_PAYMENT` with the server-side price in paise, the hold expiry (now + 10 min), and the chart snapshot. If another active booking overlaps, the constraint rejects the insert and the customer is told the slot was just taken;
   - write the consent record (§9) and the status history.
2. **Create the order**, after the commit. Call Razorpay `orders.create` with the amount in paise, currency INR, and receipt set to the booking ID. Store the order ID on the payment.
   - If the call fails, the booking stays `PENDING_PAYMENT`, and the client may call "retry order" (idempotent: it reuses an existing order).
3. The **customer pays** in Razorpay Checkout on the client.
4. **Confirm.** Either the checkout signature verification or the `payment.captured` webhook confirms. Whichever arrives first wins; the other is a no-op.
   - Check that the amount and currency match the booking snapshot.
   - Record the Razorpay fee and the tax on it, from the provider's payment record (needed for refunds, §6).
   - In one transaction: payment `CAPTURED`; booking `CONFIRMED`; outbox `booking.confirmed`.
5. The **outbox relay** enqueues these jobs:
   - create the Meet link (§8);
   - send the confirmation email and in-app notification;
   - schedule a reminder (offset configurable);
   - schedule the completion check (§8).

### 4.2 Pay with a pack credit

1. The customer must have a credit balance of at least 1 (§5.5).
2. In one transaction:
   - the same window, block and chart checks as §4.1;
   - insert the booking directly as `CONFIRMED` (no hold, no order);
   - append a `USED` entry of −1 to the credit ledger, linked to the booking. The balance constraint rejects it if the balance would go negative, which also handles two bookings racing for the last credit;
   - the consent record and status history;
   - outbox `booking.confirmed`.
3. The same jobs as §4.1 step 5 follow.

### Booking states

```
PENDING_PAYMENT ──captured──▶ CONFIRMED ──slot end──▶ AWAITING_COMPLETION ──end + 24 h, no report──▶ COMPLETED
   │       (pack credit: created directly as CONFIRMED)        │
   │ hold expired           │ └─reschedule (§7)─▶ CONFIRMED     ├─no-show reported─▶ NO_SHOW_REPORTED
   ▼                        ▼                                   │        │ end + 48 h, not disputed
EXPIRED              CANCELLED_BY_CUSTOMER /                    │        ▼
   │ late capture,    CANCELLED_BY_ASTROLOGER /                 │   NO_SHOW_CUSTOMER / NO_SHOW_ASTROLOGER
   │ slot still free  CANCELLED_BY_ADMIN                        │        ▲
   └──▶ CONFIRMED                                               └─disputed─▶ DISPUTED ─admin decides─┘
                                                                                     └──▶ COMPLETED
```

A refund is tracked on `Refund` rows, not as a booking status. A booking is never "REFUNDED"; the old project used that status.

---

## 5. Payment failure, expiry, late capture and packs

Decision D-20. The old project had defects here; see REQUIREMENTS.md §3.

| Situation | Handling |
| --- | --- |
| `payment.failed` webhook while the hold is valid | Record a `PaymentAttempt` as FAILED. **The booking stays `PENDING_PAYMENT` and the slot stays held**, so the customer can retry with the same order until the hold expires. |
| Hold expires without a capture | Expiry job: booking `EXPIRED`. The free-slot query already ignores expired holds, so a late job cannot cause a double booking. |
| Capture arrives for an `EXPIRED` booking | In one transaction, try to move the booking back to `CONFIRMED`. The exclusion constraint decides: **if the slot is still free**, the booking is confirmed and `booking.confirmed` is written. **If it is taken**, the payment is recorded as CAPTURED, the booking stays `EXPIRED`, and an outbox `refund.requested` is written (reason `LATE_CAPTURE`). Whether the fee is deducted here is C-1. |
| Capture arrives for a booking the customer abandoned or that was cancelled | Payment CAPTURED and an automatic refund (`LATE_CAPTURE`). The booking is not revived. |
| Capture amount does not match the booking | Payment flagged `AMOUNT_MISMATCH`. The booking is not confirmed. Admins are alerted, and the refund needs admin review. |
| Webhook delivered twice, or out of order (`failed` after `captured`) | The unique event ID makes duplicates a no-op. Transitions only move forward: a `failed` event never downgrades a CAPTURED payment. |
| Neither the client callback nor a webhook arrives (lost) | The reconciliation job fetches the order's payments from Razorpay for `PENDING_PAYMENT` and `EXPIRED` bookings with an open order, and applies the same transition. |
| API asleep when the webhook arrives (Render free tier) | Razorpay retries failed webhook deliveries. The external cron wakes the API, and reconciliation repairs whatever is left. See FREE-TIER-CONSTRAINTS.md. |

### 5.5 Buying a pack

Decision D-16. Open: OD-26.

1. An admin defines packs: name, number of sessions (N), price in paise (₹X), active flag. Changes are audited.
2. The customer starts a purchase. A `PackPurchase` is created as `PENDING_PAYMENT` with a snapshot of N and the price, and an order is created after the commit, as in §4.1. There is no slot hold.
3. On a verified capture, in one transaction:
   - the purchase becomes `PAID`;
   - the ledger gets one `GRANTED` entry of +N, keyed uniquely on the purchase, so a duplicate webhook cannot grant twice;
   - outbox `pack.purchased` (notification).
4. **Ledger entry types:** `GRANTED` (+N), `USED` (−1), `RETURNED` (+1), `LAPSED` (−remaining), `ADJUSTED` (± with a reason, admin only, audited).
   - The balance is the sum of entries. It must never go negative; this is enforced in a transaction with a row lock on the customer's balance row and a check constraint.
5. Credits never expire. They lapse only when the account is deleted (§14).
6. What happens to a credit when a credit-paid booking is cancelled, and whether unused credits can be refunded, is **open (OD-26)**. The proposal is in REQUIREMENTS.md §6.2.

---

## 6. Cancellation and refund

Decisions D-07, D-22. Open: C-1.

### Refund policy (admin-configurable; the values below are the decided defaults)

| Case | Refund before the fee |
| --- | --- |
| Customer cancels ≥ 24 h before the start | 100 % |
| Customer cancels 2–24 h before the start | 50 % |
| Customer cancels < 2 h before the start | 0 % |
| Customer no-show (§8) | 0 % |
| Astrologer cancels, at any time | 100 % |
| Astrologer no-show (§8) | 100 % |
| Customer declines an astrologer's reschedule (§7) | 100 % (an astrologer cancellation) |
| Admin cancels | Any amount up to what remains of the payment (override, reason required, audited) |
| Late capture on an expired or abandoned booking (§5) | 100 % (fee deduction: C-1) |

**Fee deduction (D-07):** the refund paid is `floor(paid × tier %) − Razorpay fee (including tax on it)`, never below zero. The fee is the one recorded at capture (§4.1 step 4). The exact formula is listed for confirmation as C-1.

> **Note for the owner.** Keeping the fee when the **astrologer** cancels or does not show means the customer bears a cost for something they did not cause. Your answer was clear and this document follows it. It is mentioned once here only because customers may question it, and Razorpay or consumer-protection rules could matter. Nothing else depends on it, and it can be changed in configuration later.

Credit-paid bookings follow OD-26, not this table.

### Steps
1. The actor requests cancellation. Ownership and the current status are checked; only `CONFIRMED` bookings can be cancelled. A `PENDING_PAYMENT` booking can be abandoned, which goes to `EXPIRED` with no refund.
2. In one transaction:
   - booking → `CANCELLED_BY_*`, with the reason;
   - the refund amount is computed from the policy;
   - if the amount is above zero, a `Refund` row is created as `PENDING`, with a snapshot of the policy used (tier, hours before the start, percentage, fee deducted), and an outbox `refund.requested`;
   - scheduled jobs (reminder, completion check) are marked for cancellation;
   - outbox `booking.cancelled` (notifications, Meet event deletion).
   - The slot is free again as soon as the booking stops being active; nothing else needs releasing.
3. **Refund job:** calls Razorpay `refunds.create`, using a stable idempotency reference derived from the refund ID. It stores the Razorpay refund ID and moves the refund to `PROCESSING`.
4. The `refund.processed` or `refund.failed` webhook, or reconciliation, moves the refund to `PROCESSED` or `FAILED`.
   - A `FAILED` refund is retried with backoff, then shown to admins in a dead-letter view.
5. If the amount is zero, no refund row is created, and the policy decision is recorded in the booking history.

### Admin override (D-22)
- An admin may create an additional refund on any captured payment, for any amount up to the captured amount minus the non-failed refunds so far.
- A reason is required. The admin, the amount and the reason are written to `AdminAction`.
- It follows the same refund job and states.

### Refund states

```
PENDING ──job calls provider──▶ PROCESSING ──webhook/reconcile──▶ PROCESSED
   │                               └──────────────────────────────▶ FAILED ──retry──▶ PROCESSING
   └──provider rejects permanently──▶ FAILED (admin action required)
```

**Invariant:** the sum of non-failed refunds for a payment ≤ the captured amount. It is checked in the same transaction that creates the refund, under a row lock on the payment.

---

## 7. Reschedule

Decision D-21.

1. **By the customer.** A `CONFIRMED` booking may be rescheduled **once**, 24 h or more before its start, to another free slot inside the window. There is no charge.
   - In one transaction: update the booking's start and end times (the exclusion constraint guards the new slot), increment the reschedule count, add a status-history entry, write outbox `booking.rescheduled`.
   - The jobs move the Meet event, send notifications and re-schedule the reminder and completion check.
   - The booking keeps its payment or credit and its refund tier is measured from the **new** start time.
2. **By the astrologer.** The astrologer proposes a new free slot. The proposed slot is held for the customer while the proposal is open.
   - The customer **accepts**: the booking moves as in step 1. This does not use the customer's own reschedule.
   - The customer **declines**, or does nothing until 24 h before the original start (or for 24 h, whichever is earlier): the booking becomes `CANCELLED_BY_ASTROLOGER` with a 100 % refund less the fee (§6). The exact expiry rule is a Phase 5 detail.
3. Anything else (a second customer reschedule, under 24 h) is a cancellation under the refund policy, followed by a new booking.

---

## 8. Consultation, meeting and completion

Decisions D-23, D-27.

1. `booking.confirmed` creates the `Consultation`: one per booking, enforced by a unique constraint.
2. **Meet job.** Creates a Google Calendar event on the owner's calendar with a Meet conference, and the customer as an attendee. It stores the calendar event ID and the Meet join URL.
   - The job is idempotent (a request ID derived from the consultation ID; an existing event is reused).
   - It runs outside any DB transaction and retries with backoff.
   - If it is still failing within 2 h of the start, the astrologer and admins are alerted.
   - Reschedule moves the event; cancellation deletes it.
3. The join link is given only to the booking's customer and the astrologer: by email, in-app, and through the booking API.
4. **Reminder job** at the configured offset before the start.
5. **At the slot end** the booking becomes `AWAITING_COMPLETION` (a scheduled job, or lazily the next time the booking is read).

### No-show and completion (D-27)

| Time after slot end | What can happen |
| --- | --- |
| 0–24 h | Either party may **report a no-show** of the other party. The booking becomes `NO_SHOW_REPORTED`. |
| Up to 48 h | The reported party may **dispute** it. The booking becomes `DISPUTED`. |
| 24 h, no report | The completion job marks the booking `COMPLETED` and writes `booking.completed`. |
| 48 h, report not disputed | The report stands: `NO_SHOW_CUSTOMER` (0 % refund) or `NO_SHOW_ASTROLOGER` (100 % refund less the fee, §6). |
| Any time after a dispute | An admin decides: `COMPLETED`, `NO_SHOW_CUSTOMER` or `NO_SHOW_ASTROLOGER`, with a reason (audited). |

- `booking.completed` enables the review (§11) and the report (§10).
- The astrologer may mark a booking complete early, after the slot end. This skips the 24 h wait but not the customer's right to report within 24 h.
- There is no commission, earning or payout (D-08).

---

## 9. Transcription and AI consent

Decisions D-10, D-25.

### Consent record
- One record per booking for the customer. The astrologer's consent is a single record linked to the owner's agreement, not one per booking.
- Fields: scope `{live_transcription, ai_processing}`, consent-text version, given at, withdrawn at, IP and user agent.
- The consent text says that the transcript is processed by Google's Gemini on its free tier, and that the provider may use submitted content under its terms. Names and contact details are removed first (D-25).

### Steps
1. At reservation the customer chooses **allow** or **do not allow**. Both are valid; the booking is never refused for declining.
2. The customer can withdraw until the start time. After that, withdrawal **stops new processing** (any pending AI job is cancelled and its transcript deleted), and the customer may **delete earlier summaries** at any time.
3. Effective permission is `customer consent given AND not withdrawn`. It is checked:
   - each time a transcript segment arrives (§10);
   - when the merge job starts;
   - when the AI job starts.
   - If permission is missing, the segment is rejected, or the step stops with status `SKIPPED_NO_CONSENT` and anything collected is deleted.
4. Without consent, the client apps should not start transcription at all. The backend's check is the guarantee, not the client.

---

## 10. Live transcript → summary → report

Decisions D-06, D-24, D-25, D-26. ADR 0003 (proposed). Open: C-3, C-4.

```
Customer app ─┐ segments (own mic, speech-to-text in the browser)
              ├──▶ POST /consultations/:id/transcript-segments ──▶ TranscriptSegment rows
Astrologer app┘     (consent, participant, window, size, rate, idempotent on seq)
                                         │ slot end + grace
                                         ▼
                              merge job: order by timestamp ──▶ merged transcript (temporary)
                                         │
                                         ▼
       AIProcessingJob ─ strip names/contacts ─▶ Gemini ─▶ summary + insights (validated JSON)
            │  QUEUED ─▶ PROCESSING ─▶ SUCCEEDED / FAILED / WAITING_QUOTA
            ▼
       on SUCCEEDED: delete merged transcript and all segments
            ▼
       Report(DRAFT) ─astrologer edits and approves─▶ Report(APPROVED) ─▶ PDF job ─▶ RELEASED ─▶ notify customer
```

### Steps
1. **Segment intake.** During the session each participant's app transcribes **its own microphone** and sends segments:
   - fields: client sequence number, speaker role (implied by the authenticated user), start and end timestamps, text, language if known;
   - accepted only from the booking's customer or the astrologer, for a `CONFIRMED` booking, from shortly before the start to shortly after the end (exact window fixed in Phase 7);
   - idempotent on (consultation, speaker, sequence), so a retry does not duplicate text;
   - capped in size per request and in total per consultation, and rate-limited;
   - untrusted input: stored as plain text, never rendered as HTML, **never logged**.
2. **Merge job**, after the slot end plus a grace period:
   1. re-checks consent;
   2. orders both speakers' segments by start time (ties by speaker and sequence) into one transcript labelled "Astrologer" and "Customer";
   3. if there are no segments, the consultation is marked `NO_TRANSCRIPT` and no AI job is created.
3. **AI job (Gemini):**
   1. re-checks consent;
   2. builds a minimised input: the merged transcript with names, phone numbers, email addresses and other contact details removed, plus the birth details allowed by C-3;
   3. asks for a summary, key points, recommendations and follow-ups, plus a report draft, as structured JSON validated against a schema;
   4. stores each output with provider, model, prompt version and token usage;
   5. invalid output is retried, then marked `FAILED`. There are **no placeholder strings**, unlike the old code;
   6. quota or rate-limit errors become `WAITING_QUOTA`, retried later with long backoff (D-25).
4. **Transcript deletion (D-24).**
   - On `SUCCEEDED`, the merged transcript and all segments are deleted in the same transaction that stores the result.
   - If the job has not succeeded within the maximum hold (proposed **7 days**, C-4), the transcript and segments are deleted anyway and the job is marked `FAILED` with reason `TRANSCRIPT_EXPIRED`.
   - Nobody can read or export the transcript at any point.
5. **Intelligence.**
   - Insights are labelled `AI_GENERATED`, separate from `CUSTOMER_PROVIDED` facts such as birth details.
   - Provenance records the consultation, the AI result and the processing version. Transcript spans cannot be cited, because the transcript is deleted.
   - The customer's history is built from the stored summaries and insights of consented sessions. Summaries the customer deleted are excluded.
6. **Report (D-26).**
   1. The AI's report draft is stored as `DRAFT`. If AI processing failed or was skipped, the astrologer writes the report from scratch.
   2. Only the astrologer can edit it and approve it. The customer sees nothing until approval.
   3. On approval, a PDF job renders the report and stores it privately in Supabase Storage (§13). The report becomes `RELEASED` and the customer is notified.
   4. A released report is not edited in place; a correction creates a new version that goes through approval again.
7. **Reprocessing.** While the transcript still exists, an admin can retry the AI step. After deletion, nothing can be reprocessed.

### Access
- Summaries, insights and released reports are visible to the booking's customer, the astrologer and admins (admin access is logged).

---

## 11. Reviews

Decision D-28.

1. Allowed only for a `COMPLETED` booking, only by its customer, and only once per booking (unique constraint).
2. The review is **published immediately**.
3. Any signed-in user can report a review, with a reason. Reports are listed for admins. A review stays visible until an admin acts.
4. An admin can **hide** a review, with a reason; the action is audited. Hidden reviews are excluded from the rating. An admin can also unhide.
5. The rating aggregate counts visible reviews only. The consultation count comes from `COMPLETED` bookings, not from the number of reviews (a bug in the old code).

---

## 12. Revenue and refund reports

Decision D-08. Open: OD-08 (tax).

There is no commission, earning or payout: all revenue belongs to the owner. Reports are computed by SQL over payments and refunds; there is no separate ledger.

| Report | Contents |
| --- | --- |
| Revenue by period | Gross captured, Razorpay fees, refunds, net. Split by session payments and pack sales. |
| Refunds by period | Count and amount by reason (customer tier, astrologer cancellation, no-show, late capture, admin override). |
| Bookings by period | Confirmed, completed, cancelled by whom, no-show, expired. |
| Credits | Credits granted, used, returned and lapsed; outstanding credit balance (the open liability of never-expiring credits). |

Tax fields (OD-08) are added once an accountant has advised.

---

## 13. Documents and private files

Decision D-12.

Covers report PDFs, customer-provided documents (if a later phase adds them) and database backups. **No audio is stored.**

- Files live in **private** Supabase Storage buckets. The DB holds:
  - key;
  - bucket;
  - size;
  - MIME type;
  - checksum;
  - owner;
  - purpose;
  - upload status;
  - retention.
- Downloads use short-lived signed URLs issued after an authorization check. Access to reports is logged (`DocumentAccessLog`). Signed URLs are never logged.
- A retention job deletes expired objects, then marks their rows deleted.
- Backups go to a separate bucket that only the service key can reach (FREE-TIER-CONSTRAINTS.md).

---

## 14. Account deletion and suspension

Decisions D-29, D-30.

### Customer deletes their account
1. The customer confirms deletion. Sign-in is blocked immediately and all sessions are revoked.
2. Each upcoming `CONFIRMED` booking is cancelled as `CANCELLED_BY_CUSTOMER` under the normal refund policy (§6).
3. Unused credits lapse: one `LAPSED` ledger entry for the remaining balance.
4. Within **30 days** a deletion job removes:
   - profile and contact details;
   - birth charts and chart snapshots;
   - consent records' personal fields;
   - summaries, insights, reports and their PDFs;
   - reviews (or anonymises the author, decided in Phase 2).
5. Payment, refund and booking records are kept, **anonymised**, for about 8 years (C-2).

### Admin suspends an account
- Sign-in is blocked and sessions revoked. The action is audited with a reason.
- Upcoming bookings and credits are not touched automatically. The admin handles them case by case, using cancellation and the refund override (D-22).

---

## 15. Notifications

Decision D-13. Email is sent through the Gmail API from the owner's Google account; in-app notifications are DB rows.

| Event | Recipients | Channel |
| --- | --- | --- |
| Booking confirmed (with Meet link) | Customer, astrologer | Email + in-app |
| Booking cancelled (with refund amount) | Customer, astrologer | Email + in-app |
| Reschedule proposed, accepted or declined | Customer, astrologer | Email + in-app |
| Reminder before the session | Customer, astrologer | Email + in-app |
| Meet link unavailable close to the start | Astrologer, admins | Email |
| No-show reported or disputed | Both parties; admins on dispute | Email + in-app |
| Refund processed or failed | Customer (admins if failed) | Email + in-app |
| Pack purchased | Customer | Email + in-app |
| Report ready | Customer | Email + in-app |
| Review reported | Admins | In-app |

Rules:
- Every notification is created from an outbox event and sent by a job.
- Delivery attempts are recorded.
- Retries are bounded. Gmail daily limits are respected (FREE-TIER-CONSTRAINTS.md); a quota error delays the email, it does not drop it.
- There is a per-recipient idempotency key (event ID + channel + recipient).
- Emails never contain summary text, birth details or long-lived signed URLs.

---

## 16. Administration

- **Users:** list and search (paginated), suspend or reinstate (audited), view a profile.
- **Bookings:** search, view the status history, cancel, decide no-show disputes (§8).
- **Slots:** block and unblock (§3).
- **Payments:** view payments, refunds and webhook events; trigger reconciliation; retry a failed refund; issue an override refund (§6).
- **Packs:** create, edit, retire (§5.5); adjust a customer's credits with a reason.
- **Reviews:** view reported reviews, hide or unhide (§11).
- **Jobs:** view failed, waiting-for-quota and dead-lettered jobs; retry them.
- **Configuration:** slot times, booking window, hold length, refund tiers and hours, session price, reminder offset. Every change is versioned and audited, and applies only to future bookings or sales.
- **Reports:** §12.

Every mutating admin action writes an `AdminAction` record: actor, action, target, before and after values (non-secret), reason, time.

---

## 17. Coverage check against Phase 0 acceptance criteria

The criterion is "every major feature has a defined workflow". ARCHITECTURE.md §4.1 lists more modules than this scope needs; ADRs 0003 and 0004 (proposed) record which are dropped.

| ARCHITECTURE.md §4.1 module | Workflow section |
| --- | --- |
| Auth, Users | §1, §14 |
| Customers | §2, §14 |
| Astrologers | §1 (allow-list); single profile, no onboarding (ADR 0004) |
| Services, Availability, Slots | §3 (fixed slots, blocking) |
| Bookings | §4, §5, §6, §7 |
| Payments, Refunds | §4, §5, §6 |
| Packs (replaces Subscriptions) | §4.2, §5.5 |
| Consultations, Meetings | §8, §9 |
| Recordings, Transcription | Replaced by live transcript intake, §10 (ADR 0003) |
| AI Processing, Consultation Intelligence | §10 |
| Reports, Documents | §10, §13 |
| Notifications | §15 |
| Commissions | Dropped (D-08, ADR 0004); revenue reports in §12 |
| Admin, Analytics | §12, §16 |
| Reviews | §11 |
