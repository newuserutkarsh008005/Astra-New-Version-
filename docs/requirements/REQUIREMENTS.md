# ASTRA Backend — Requirements (Phase 0)

Status: **Draft for review** · Phase 0 deliverable (ARCHITECTURE.md §15) · Last updated 2026-12-13

Related documents in this folder:
- [BUSINESS-WORKFLOWS.md](BUSINESS-WORKFLOWS.md): state machines and workflows
- [INTEGRATIONS.md](INTEGRATIONS.md): external providers and their responsibilities
- [CAPACITY-REQUIREMENTS.md](CAPACITY-REQUIREMENTS.md): load, data and volume estimates
- [FREE-TIER-CONSTRAINTS.md](FREE-TIER-CONSTRAINTS.md): hosting and provider limits

This document records:
- what the backend must support;
- the product decisions the owner has made;
- what the old project actually does;
- the decisions that are still open.

It is the source the later phases build from. It does not define Prisma models; those are designed in Phase 2.

**Scope in one paragraph.** ASTRA serves **one astrologer, who is also the business owner**. Customers sign in with Google, keep one or more birth charts, and book one of three fixed one-hour video slots a day (14:00, 16:00 and 18:00 IST), from two days ahead up to 30 days ahead. They pay per session or with credits from a prepaid consultation pack. The session runs on Google Meet. If the customer consents, each participant's app transcribes its own side live in the browser and sends the text to the backend. The backend merges both sides, has Gemini draft a summary and insights, and then discards the transcript. The astrologer edits and approves the report, which is released in the app and as a PDF. There is no commission, earnings ledger or payout, because all revenue belongs to the owner.

---

## 1. Product decisions

The project owner made these decisions on 2026-12-13. They are binding unless changed through an ADR. D-06, D-07, D-08 and D-10 were first recorded in a broader form and have been revised by the later answers; the revised text is shown.

### 1.1 Platform and infrastructure

| # | Topic | Decision |
| --- | --- | --- |
| D-01 | Repository | A new, independent Git repository (this one). The old project is reference only. |
| D-02 | Database | PostgreSQL on **Neon** (free tier). |
| D-03 | Hosting | **Render** free web service, plus a **free external cron** service to wake the API and trigger scheduled work. See ADR 0002 (proposed). |
| D-04 | Login | **Google sign-in only** for every role. No passwords, no email-link login. See ADR 0001 (proposed). |
| D-05 | AI budget | **Free tiers only.** No paid AI usage. |
| D-11 | Market | **India only, INR only.** Amounts are stored as integer paise. All timestamps are stored in UTC. IST is the default display timezone, and each user's own timezone is stored. |
| D-12 | Object storage | **Supabase Storage** (free tier), private buckets with signed URLs. Used for customer documents, report PDFs and database backups. No audio is stored. |
| D-13 | Email | **Gmail API**, sending from the owner's Google account. Notifications are sent by **email and in-app**. No SMS or push. |

### 1.2 Business scope

| # | Topic | Decision |
| --- | --- | --- |
| D-08 | Astrologers and payouts (revised) | **One astrologer, permanently, and that astrologer is the owner.** There is no astrologer onboarding, no commission, no earnings ledger and no payout. Revenue and refund reports are enough. (First recorded as "track payouts, pay manually"; superseded.) See ADR 0004 (proposed). |
| D-09 | Consultation format | **Scheduled video consultations only**, at a fixed price and a fixed 1-hour duration. No chat, voice-only or instant consultations. |
| D-14 | Roles | The **admin** and **astrologer** roles are granted only to Google email addresses listed in an environment allow-list. The owner may hold both roles. Every other Google sign-in is a customer. There is one admin role, with no finance or support sub-roles. |
| D-15 | Birth profile | A customer must have a birth profile before booking: name, date of birth, time of birth (which may be "unknown") and place of birth. A customer may keep extra charts (for example a child's) and picks the chart for each booking. |
| D-16 | Consultation packs | Admin-defined packs: **N sessions for ₹X**. Credits **never expire**. One credit pays for one session, whatever the single-session price is at booking time. A later price change does not alter credits already sold. There are no subscriptions. |

### 1.3 Slots and booking

| # | Topic | Decision |
| --- | --- | --- |
| D-17 | Slots | **Three fixed slots a day: 14:00–15:00, 16:00–17:00 and 18:00–19:00 IST.** The slot times live in admin configuration, not in code. |
| D-18 | Booking window | Bookable from **day + 2 to day + 30**, counted in IST calendar days. On the 13th, the earliest bookable day is the 15th. The window lives in admin configuration. |
| D-19 | Blocking | The astrologer or an admin can block a whole day or a single slot. |
| D-20 | Payment hold | A reservation holds the slot for **10 minutes**. If a payment is captured after the hold expired, the booking is confirmed when the slot is still free. Otherwise the payment is refunded automatically. |
| D-21 | Rescheduling | A customer may reschedule **once**, 24 h or more before the start, to another free slot at no charge. An astrologer-initiated reschedule needs the customer's acceptance; if the customer declines, it becomes an astrologer cancellation with a 100 % refund (less the fee, D-07). |

### 1.4 Money

| # | Topic | Decision |
| --- | --- | --- |
| D-07 | Refunds (revised) | **Tiered by notice.** Customer cancels ≥ 24 h before the start: 100 %. 2–24 h: 50 %. Under 2 h, or the customer does not show: 0 %. The astrologer cancels or does not show: 100 %. **The Razorpay fee for the payment is deducted from every refund, including astrologer cancellations.** The hours and percentages are admin-configurable. |
| D-22 | Admin refund override | An admin may refund any amount up to the amount paid (less anything already refunded). A reason is required and the action is audited. |

### 1.5 Consultations, transcription and AI

| # | Topic | Decision |
| --- | --- | --- |
| D-23 | Video | **Google Meet.** The owner connects their Google Calendar once, and each confirmed booking gets a calendar event with a Meet link. Meet recording is not used. |
| D-06 | Recording and transcription (revised) | **No recording and no audio ever reaches the backend.** If the customer consented, each participant's app transcribes **its own microphone** live in the browser and sends text segments with timestamps. The backend merges both sides by timestamp. See ADR 0003 (proposed). (First recorded as "find a free recording alternative"; superseded.) |
| D-24 | What is kept | **Summary and insights only.** The merged transcript is used to produce the summary and is then deleted. It is never shown to anyone and never exported. |
| D-25 | LLM | **Gemini free tier.** The consent text discloses that the provider may use submitted content under its free-tier terms. Names and contact details are removed before anything is sent. If the free quota is exhausted, the job waits and retries; nothing is dropped. |
| D-10 | Consent (revised) | **Consultations are allowed without consent.** Consent covers live transcription and AI processing. It is requested at booking and can be withdrawn until the session starts. Without it, no transcript is accepted and no AI job runs. Withdrawal stops new processing; the customer may also delete earlier summaries. The astrologer consents once, through the owner's agreement. |
| D-26 | Reports | Gemini drafts the report. The astrologer edits and approves it, and only then is it released to the customer, in the app and as a PDF. |
| D-27 | No-show and completion | Either party may report a no-show within **24 h** of the slot end. The other party may dispute it until **48 h** after the slot end. An admin decides disputes. A booking with no report is completed automatically at **slot end + 24 h**. |

### 1.6 Reviews, data and accounts

| # | Topic | Decision |
| --- | --- | --- |
| D-28 | Reviews | **Published immediately.** Only after a completed session, one per session. Any signed-in user can report a review, and an admin can hide it with a reason. |
| D-29 | Retention | Data is kept while the account is active. On account deletion, personal data, birth charts and summaries are deleted within **30 days**. Payment and booking records are kept, anonymised, for **about 8 years** (to be confirmed with an accountant). |
| D-30 | Account deletion and suspension | When a customer deletes their account, upcoming bookings are cancelled under the normal refund rules (D-07) and unused pack credits lapse. An admin suspension is handled case by case with the admin refund override (D-22). |

---

## 2. Roles and permissions

### 2.1 Roles

| Role | How it is obtained | Notes |
| --- | --- | --- |
| Anonymous | Not signed in | Can see the astrologer profile, prices, packs and free slots. |
| Customer | Default role for every Google sign-in whose email is not on an allow-list | Books, pays, buys packs, keeps birth charts. |
| Astrologer | The Google email is on the astrologer allow-list (D-14) | Exactly one astrologer. One `User` identity with an astrologer profile, never a duplicate user. |
| Admin | The Google email is on the admin allow-list (D-14) | Never self-assigned. The owner may be both astrologer and admin. |
| System | The worker or job process, and verified provider webhooks | Not a user. It acts only through defined jobs and webhook handlers. |

Allow-list changes take effect at the user's next sign-in or token refresh, and every role change is written to the security audit log.

### 2.2 Permission matrix

Key:
- **own**: only resources the caller owns (their bookings, charts, payments).
- **all**: every record. With one astrologer, "all bookings" and "the astrologer's bookings" are the same set.
- **—**: not permitted.

| Capability | Anonymous | Customer | Astrologer | Admin |
| --- | --- | --- | --- | --- |
| View astrologer profile, prices and packs | yes | yes | yes | yes |
| View free slots | yes | yes | yes | yes |
| Sign in or out, view and update own profile | — | own | own | own |
| Create, edit, delete birth charts | — | own | — | — |
| Buy a consultation pack | — | own | — | — |
| Create a booking (pay or use a credit) | — | own | — | — |
| View bookings | — | own | all | all |
| Cancel a booking | — | own (tiered refund) | all (100 % less fee) | all (override, audited) |
| Reschedule a booking | — | own (once, ≥ 24 h) | propose; customer accepts | all (audited) |
| Report a no-show | — | own | all | — |
| Dispute a no-show report | — | own | all | — |
| Decide a no-show dispute | — | — | — | all (audited) |
| Block a day or a slot | — | — | yes | yes |
| Start a payment | — | own | — | — |
| View payment status | — | own | all | all |
| Issue an override refund | — | — | — | all (audited) |
| Give or withdraw transcription consent | — | own (before start) | once, via owner agreement | — |
| Submit live transcript segments | — | own booking, during the session | all, during the session | — |
| Edit and approve a report | — | — | yes | — |
| View a released report or summary | — | own | all | all (access logged) |
| Delete own summaries | — | own | — | — |
| View a customer's consultation history | — | own | all | all (access logged) |
| Write a review | — | own, after completion | — | — |
| Report a review | — | yes | yes | — |
| Hide a review | — | — | — | all (reason, audited) |
| Configure slots, window, refund tiers, packs, prices | — | — | — | all (audited) |
| View revenue and refund reports | — | — | yes | yes |
| Delete own account | — | own | — | — |
| Suspend an account | — | — | — | all (audited) |

Rules that apply across the matrix:
- Every ownership check runs on the server inside the owning module. Role alone is never enough. The old project had a `getPayment` IDOR: any signed-in user could read any payment.
- Every admin action that changes money, roles, configuration, reviews or another user's data writes an audit record (`AdminAction` or `AuditLog`, ARCHITECTURE.md §5.3).
- The merged transcript is not in the matrix because nobody can read it (D-24).
- A suspended or deleted user cannot sign in.

---

## 3. Capabilities

**Old project status** is what I observed by reading the old code under `updated_backend/`. I did **not** run the old project's tests in this session. The highest status I can therefore give old code is IMPLEMENTED BUT NOT VERIFIED (§18). In this new repository every capability is **NOT IMPLEMENTED**.

**Target phase** is the ARCHITECTURE.md §15 phase that builds the capability.

| Area | Capability | Old project status | Key gaps found in the old code | Target phase |
| --- | --- | --- | --- | --- |
| Auth | Google sign-in, allow-list roles | NOT IMPLEMENTED | Old code had email and password login only. Its Google OAuth was used only to connect an astrologer's calendar. | 3 |
| Auth | Sessions, refresh rotation, revocation | IMPLEMENTED BUT NOT VERIFIED | No refresh-token reuse detection (`replacedBy` unused). Logout revokes all sessions. IP and user agent stored as `'unknown'`. Every request does a session DB lookup. | 3 |
| Auth | Role-based access and ownership checks | PARTIALLY IMPLEMENTED | `requireRole` exists, but `getPayment` has no ownership check and `completeBooking` has no authorization check in the service. | 3 |
| Customers | Profile and birth charts | PARTIALLY IMPLEMENTED | One set of birth details per user. `birthTime` stored as a string. No timezone field. No extra charts. | 4 |
| Astrologer | The owner's single profile | IMPLEMENTED BUT NOT VERIFIED | Old code is multi-astrologer, with verification and onboarding that are no longer needed. Fee stored as a Float. | 4 |
| Pricing | Session price and packs | PARTIALLY IMPLEMENTED | Prices stored as Float rupees. No packs. | 5 |
| Slots | Fixed daily slots, window, blocking | PARTIALLY IMPLEMENTED | Old slots are created manually, with times as `"HH:MM"` strings. Overlap is possible. `releaseSlot` has no status guard. `getUserSlots` queries a relation that does not exist. No blocking. | 5 |
| Bookings | Create, cancel, complete, reschedule | PARTIALLY IMPLEMENTED | **Razorpay order created inside the DB transaction.** `+05:30` hard-coded. Reschedule has no notice rule. | 5 |
| Packs | Credit ledger, booking with a credit | NOT IMPLEMENTED | Old code had only an `isPremium` flag. | 5 / 6 |
| Payments | Order, checkout verification, webhooks | IMPLEMENTED BUT NOT VERIFIED | Webhook HMAC check and event-ID idempotency are good. Defects: money is a Float multiplied by 100; `payment.failed` releases the slot but leaves the booking PENDING, so the customer cannot retry; the outbox is processed inline inside the webhook request. | 6 |
| Refunds | Policy-based refunds, fee deduction, override | PARTIALLY IMPLEMENTED | Every cancellation refunds the **full** amount. The refund endpoint lets the customer or astrologer refund any amount at any time. Only one refund per payment (`paymentId @unique`). A late-capture auto-refund writes a `refundId` field missing from the schema, so it fails at runtime. | 6 |
| Reconciliation | Repair payments in an uncertain state | NOT IMPLEMENTED | — | 6 |
| Revenue reports | Revenue, refunds and fees by period | PARTIALLY IMPLEMENTED | Dashboard counts only. `revenueByDay` returns an empty array. | 9 |
| Meetings | Google Meet link per booking | IMPLEMENTED BUT NOT VERIFIED | Google Calendar event with a Meet link. OAuth state signed with the reused `JWT_SECRET`. | 7 |
| Consent | Transcription and AI consent | NOT IMPLEMENTED | No consent check anywhere before transcription. | 7 |
| Transcript intake | Live segments from both participants, merge | NOT IMPLEMENTED | Old code uploaded a recording from Drive and transcribed it with Gemini audio input. That approach is dropped (D-06). | 7 / 8 |
| AI processing | Summary, insights, report draft | PARTIALLY IMPLEMENTED | Failures are replaced with placeholder strings (for example `'Summary generation failed'`). Birth details, names and the full transcript are sent to the provider. No provenance. | 8 |
| Consultation history | One customer's summaries over time | NOT IMPLEMENTED | — | 8 |
| Reports | Astrologer approval, in-app and PDF | PARTIALLY IMPLEMENTED | JSON report only, no approval step, no PDF, no document storage. | 9 |
| Documents | Private storage, signed access | NOT IMPLEMENTED | Old root version used ImageKit for images only. | 9 |
| Notifications | Email and in-app, reminders | PARTIALLY IMPLEMENTED | SMTP email (blocked on Render free) and in-app rows exist, but only the first channel is sent. `scheduleReminders` is a stub that returns `true`. A search found no callers of the booking or payment notification functions outside the notifications module. | 9 |
| Reviews | Rating, comment, report, hide | PARTIALLY IMPLEMENTED | Allowed once payment succeeds, not after completion. `totalConsults` is overwritten with the review count. | 9 |
| Admin | Configuration, disputes, overrides, audit | PARTIALLY IMPLEMENTED | Guarded by `requireRole('ADMIN')`. No audit trail. Exports return unpaginated data. | 9 |
| Jobs | Durable background jobs | PARTIALLY IMPLEMENTED | pg-boss runs inside the API process. `cancelJobsForBooking` calls `boss.filter`, which does not appear to be a pg-boss API. | 1 / 5 |
| Ops | Health check, deploy, backups | IMPLEMENTED BUT NOT VERIFIED | `/health` endpoint. Render free tier with no worker service. | 1 / 10 |

Tests in the old project: 6 files covering health and 404 handling, login, OAuth state, Google token lifecycle, token encryption, webhook and checkout signatures, webhook idempotency, concurrent slot reservation, the payment lifecycle, and AI report persistence. They have **not been run** in this session.

---

## 4. Functional requirements

Each requirement has an ID so later phases can reference it. Workflow detail is in BUSINESS-WORKFLOWS.md.

### 4.1 Identity and access (Phase 3)
- **R-AUTH-1** Sign-in uses the Google OAuth 2.0 authorization-code flow with `state` and PKCE.
  - The backend verifies the ID token: audience, issuer, expiry, and `email_verified = true`.
- **R-AUTH-2** A user is identified by the Google subject ID (`sub`), not by email address.
  - The email address is stored and refreshed at each sign-in.
- **R-AUTH-3** After sign-in, ASTRA issues its own credentials:
  - a short-lived access credential;
  - a rotating refresh credential with reuse detection, where reuse revokes the whole token family.
  - Per-device logout and logout-all are both supported.
- **R-AUTH-4** Roles come from the environment allow-lists (D-14), matched on the verified email address. Allow-lists are validated at startup.
- **R-AUTH-5** Google sign-in and the owner's calendar authorization (for Meet links) are separate flows with separate scopes (ARCHITECTURE.md §8.2).
- **R-AUTH-6** Rate limiting applies to sign-in, the token refresh and the OAuth callback.
- **R-AUTH-7** Security audit events are recorded: sign-in, refresh-reuse detection, role change, suspension, deletion.

### 4.2 Customers, astrologer, pricing (Phases 4–5)
- **R-CUS-1** A customer can keep several birth charts (name, date, time or "unknown", place). Exactly one chart is chosen for each booking, and the booking keeps a reference to it.
- **R-CUS-2** A booking cannot be created without a chart (D-15).
- **R-AST-1** There is exactly one astrologer profile. It belongs to the user whose email is on the astrologer allow-list. There is no application or verification flow.
- **R-PRC-1** The single-session price is in paise and lives in admin configuration. Each price change is audited and applies only to bookings created afterwards.

### 4.3 Slots and booking (Phase 5)
- **R-SLOT-1** Free slots are derived from the configured daily slot times (D-17), the booking window (D-18), blocks (D-19) and existing active bookings. All calendar arithmetic uses IST calendar days and is stored in UTC.
- **R-SLOT-2** No two active bookings overlap in time. This is enforced by a **database constraint** on the booked time range, not only by application checks, so it still holds if the configured slot times change later. Whether slots are persisted rows or computed is decided in Phase 2 (recommendation: computed, with the constraint on bookings).
- **R-SLOT-3** A block cannot silently remove a confirmed booking. Blocking a slot that is already booked is rejected, or the astrologer must cancel the booking (100 % refund less fee) as a separate, explicit action.
- **R-BKG-1** Reserving a slot is atomic. Exactly one customer wins a contested slot (ARCHITECTURE.md §5.4 invariant 2).
- **R-BKG-2** A paid reservation holds the slot for 10 minutes (D-20, configurable).
  - An expired hold is treated as free **by the availability query itself**, so correctness does not depend on the expiry job running on time. This matters because the free host sleeps (FREE-TIER-CONSTRAINTS.md).
- **R-BKG-3** The price is computed on the server when the booking is created and stored on the booking. The client's price is never trusted.
- **R-BKG-4** No external API call runs inside a database transaction. The Razorpay order is created after the booking transaction commits.
- **R-BKG-5** The booking window (day + 2 to day + 30, D-18) is checked on the server against the current IST date.
- **R-BKG-6** Every status change is recorded in the booking status history, with who caused it and why.
- **R-BKG-7** Rescheduling follows D-21. The customer's one free reschedule is counted on the booking. A rescheduled booking keeps its payment or credit.

### 4.4 Packs (Phases 5–6)
- **R-PKG-1** An admin defines packs: name, number of sessions, price in paise, active flag. Retiring a pack stops new sales and leaves sold credits untouched.
- **R-PKG-2** A pack is paid through Razorpay under the same rules as a session (R-PAY-*). Credits are granted only after a verified capture, exactly once per payment.
- **R-PKG-3** Credits are an append-only ledger (granted, used, returned, lapsed, adjusted). The balance can never go negative; this is enforced in a transaction backed by a database constraint.
- **R-PKG-4** Booking with a credit reserves the slot and uses the credit in the same transaction. There is no payment hold.
- **R-PKG-5** Credits never expire (D-16). On account deletion, unused credits lapse (D-30).
- **R-PKG-6** What happens to a credit when a credit-paid booking is cancelled, and whether unused credits can be refunded, is **open** (OD-26).

### 4.5 Payments and refunds (Phase 6)
- **R-PAY-1** Money is stored as integer paise. Currency is always INR.
- **R-PAY-2** A frontend success callback never confirms a booking by itself.
  - Only a verified checkout signature, a verified webhook, or a reconciliation fetch from Razorpay changes payment state.
- **R-PAY-3** Webhooks are checked against the raw body (HMAC-SHA256, timing-safe comparison).
  - Each event is stored by event ID and applied at most once.
  - Out-of-order delivery is tolerated.
- **R-PAY-4** A failed payment attempt does **not** release the slot while the hold is still valid. The customer can retry on the same order until the hold expires.
- **R-PAY-5** A capture that arrives after the hold expired confirms the booking if the slot is still free (D-20). If it is not free, or the booking was cancelled, a full automatic refund is issued through the outbox, idempotently.
- **R-PAY-6** A reconciliation job fetches the provider state for payments and refunds stuck in a pending state for longer than a threshold.
- **R-PAY-7** The Razorpay fee (including tax on it) is recorded for every captured payment, from the provider's payment record.
- **R-REF-1** Refund amounts come from the policy (D-07). Neither the customer nor the astrologer can choose an amount. Only an admin can override (D-22).
- **R-REF-2** The policy refund is `floor(paid × tier %) − Razorpay fee`, never below zero. If this formula is not what the owner intends, it must be corrected before Phase 6 (§6.2).
- **R-REF-3** A payment may have more than one refund row (for example a policy refund followed by an admin adjustment).
  - The total refunded can never exceed the captured amount. This is enforced inside a transaction.
- **R-REF-4** The policy applied (tier, hours before start, percentage, fee deducted) is copied onto the refund record. Later changes to the policy do not rewrite history.
- **R-REF-5** An admin override records the amount, the reason and the admin, and is audited.
- **R-REV-RPT-1** Revenue and refund reports by period: gross captured, refunds, Razorpay fees, net, broken down by session payments and pack sales. Reports are derived from payment and refund records; there is no separate ledger to keep in step.

### 4.6 Consultations and consent (Phase 7)
- **R-CON-1** Each confirmed booking has exactly one consultation, with a Google Meet link created on the owner's calendar (D-23). Meeting creation runs as a job after the booking is confirmed, never inside the booking transaction.
- **R-CON-2** Consent is requested at booking and stored as a consent record: who gave it, when, which consent-text version, and its scope (live transcription and AI processing, including the Gemini data-use disclosure).
  - It can be withdrawn until the consultation start time.
  - After the session, the customer can delete earlier summaries (D-10).
- **R-CON-3** Without active customer consent **no transcript segment is accepted and no AI job is created**. The check happens when segments arrive and again when each job runs.
- **R-CON-4** Live transcript segments:
  - are accepted only from the booking's customer or the astrologer, only for that booking, and only from shortly before the start until shortly after the end (window to be fixed in Phase 7);
  - carry the speaker's role, a client sequence number and start and end timestamps;
  - are idempotent on (booking, speaker, sequence), so retries do not duplicate text;
  - have size and rate limits per request and per booking;
  - are treated as untrusted input and never logged.
- **R-CON-5** After the session, the backend merges both speakers' segments in timestamp order into one transcript and queues the AI job. The transcript is deleted as soon as the summary succeeds (D-24), and in any case after a maximum hold (proposed 7 days, §6.2) even if the summary never succeeds.
- **R-CON-6** No-show reporting, disputes and automatic completion follow D-27.

### 4.7 AI processing and consultation history (Phase 8)
- **R-AI-1** AI work never runs inside an API request. Each step is a background job, and each attempt records:
  - status;
  - provider;
  - model;
  - prompt or processing version;
  - input and output references;
  - attempt count;
  - failure reason;
  - usage metadata.
- **R-AI-2** A failure is a recorded FAILED state with a reason, not a placeholder string. Failed steps can be retried by an admin or the system.
- **R-AI-3** AI output is labelled as AI-generated and kept separate from customer-provided facts. Because the transcript is deleted, provenance records the consultation and the processing version, not transcript spans.
- **R-AI-4** Before anything is sent to Gemini, names, phone numbers, email addresses and other contact details are removed from the transcript and from the chart (D-25). Whether birth date, time and place are sent is listed for confirmation in §6.2.
- **R-AI-5** Quota exhaustion is handled as a retryable wait (`WAITING_QUOTA`), not as data loss. A job that stays waiting is visible to an admin.
- **R-AI-6** Consultation history for a customer is built only from stored summaries and insights of consented sessions. Summaries the customer deleted are excluded.

### 4.8 Reports, notifications, reviews, admin (Phase 9)
- **R-RPT-1** A report belongs to one booking. It starts as an AI draft, which only the astrologer can edit and approve. The customer sees nothing until approval (D-26).
- **R-RPT-2** On approval, a PDF is generated by a job and stored privately in Supabase Storage. The customer reads the report in the app or downloads the PDF through a short-lived signed URL.
- **R-NTF-1** Notifications go through a job, never inline, by email (Gmail API) and in-app:
  - booking confirmed (with the Meet link);
  - booking cancelled and refund issued;
  - reschedule proposed, accepted or declined;
  - reminder before the session;
  - no-show reported or disputed;
  - report ready;
  - pack purchased.
- **R-REV-1** One review per completed booking, by its customer only. It is published immediately. A reported review stays visible until an admin hides it with a reason. Hidden reviews do not count towards the rating. Consultation counts come from bookings, not from reviews.
- **R-ADM-1** Admin operations are paginated and audited. Exports never include secrets, tokens, transcripts or birth details unless the export is explicitly for that customer's own data request.
- **R-ADM-2** An admin can change: slot times, booking window, refund tiers and hours, the session price, packs. Each change is audited and applies only to future bookings or sales.

---

## 5. Non-functional requirements

| ID | Requirement | Source |
| --- | --- | --- |
| NFR-1 | Registered users: 2,000 at launch, 10,000 within one year (ARCHITECTURE.md §2). Booking volume is capped by the schedule at **3 sessions a day**, at most about 93 a month and about 1,100 a year. | ARCHITECTURE.md §2, D-17, CAPACITY-REQUIREMENTS.md |
| NFR-2 | Load-test targets stay as ARCHITECTURE.md §2.1 sets them: 100 simultaneous users, 50 rps sustained, 100 rps burst, p95 under 500 ms (excluding provider latency). Expected real load is far lower; the realistic peak is many customers trying to book the same few slots when a new day opens. Whether the free tier can meet the §2.1 targets is checked in Phase 1 (FREE-TIER-CONSTRAINTS.md). | ARCHITECTURE.md §2.1 |
| NFR-3 | Free-tier hosting and infrastructure only | ARCHITECTURE.md §11, FREE-TIER-CONSTRAINTS.md |
| NFR-4 | Environment validated at startup. Fail fast if a required variable is missing, including the role allow-lists. | CLAUDE.md |
| NFR-5 | Secrets, tokens, transcript text, birth details and signed URLs never appear in logs, errors or fixtures | CLAUDE.md, ARCHITECTURE.md §10 |
| NFR-6 | Webhooks and jobs are idempotent. Critical invariants (slot overlap, refund total, credit balance) are backed by DB constraints. | ARCHITECTURE.md §5.4, §7.1 |
| NFR-7 | Timestamps stored in UTC. User timezone stored. IST is the display default and the basis of slot and window rules. | D-11, D-17, D-18 |
| NFR-8 | Personal-data handling meets India's Digital Personal Data Protection Act 2023 obligations as they apply (D-10, D-29). This needs the owner's legal confirmation. | ARCHITECTURE.md §10.3 |

---

## 6. Decisions register

### 6.1 Original open decisions and their outcome

| ID | Topic | Status | Outcome |
| --- | --- | --- | --- |
| OD-01 | Video provider | Decided | Google Meet (D-23). |
| OD-02 | How a recording reaches ASTRA | Decided | No recording. Live browser transcription on both sides (D-06). |
| OD-03 | Transcription provider and quota | Decided | No backend transcription provider. The "queue and wait" rule applies to the LLM (D-25, R-AI-5). |
| OD-04 | LLM provider and data use | Decided | Gemini free tier, disclosed in the consent text, names and contacts removed first (D-25). |
| OD-05 | Refund tier details | Decided | D-07, D-22, D-27. |
| OD-06 | Rescheduling | Decided | D-21. |
| OD-07 | Commission model | Dropped | No commission (D-08). |
| OD-08 | Tax treatment (GST on the owner's sales, invoices) | **Open** | Needs a qualified professional. Data fields can be reserved in Phase 2. Blocks Phase 6. |
| OD-09 | Astrologer onboarding | Dropped | Single owner-astrologer (D-08, D-14). |
| OD-10 | Review moderation | Decided | Post-moderation (D-28). |
| OD-11 | Cross-astrologer visibility | Dropped | Only one astrologer. |
| OD-12 | Retention and deletion | Decided | D-24, D-29, D-30. The 8-year figure is to be confirmed. |
| OD-13 | Subscriptions | Decided | No subscriptions; consultation packs instead (D-16). |
| OD-14 | Notification channels | Decided | Email and in-app (D-13). |
| OD-15 | Worker hosting on the free tier | Decided (delegated) | ADR 0002 accepted; worker mode B until V-3 measures (re-review pending). |
| OD-16 | Object storage | Decided | Supabase Storage (D-12). |
| OD-17 | Email provider | Decided | Gmail API (D-13). |
| OD-18 | Slot model | Decided in substance | Fixed configured slots (D-17 to D-19). Persisted or computed is a Phase 2 design choice (R-SLOT-2). |
| OD-19 | Booking window and hold | Decided | D-18, D-20. |
| OD-20 | Admin bootstrap and sub-roles | Decided | Env allow-list, one admin role (D-14). |
| OD-21 | Astrologer consent | Decided | Once, through the owner's agreement (D-10). |
| OD-22 | Birth details | Decided | Required, several charts allowed (D-15). What is sent to Gemini: §6.2. |
| OD-23 | Report format and release | Decided | D-26. |
| OD-24 | Completion and no-show | Decided | D-27. |
| OD-25 | Deactivated accounts | Decided | D-30. |

### 6.2 Still open, or to confirm

| ID | Item | My proposal | Blocks |
| --- | --- | --- | --- |
| OD-08 | Tax treatment | Ask an accountant. | Phase 6 |
| OD-26 | Pack credits on cancellation, and refund of unused credits | Treat a credit like a payment: ≥ 24 h, the credit is returned; 2–24 h and under 2 h, the credit is used (there is no half credit); astrologer cancellation, the credit is returned. Unused credits are not refundable except by admin override. | Phase 6 |
| C-1 | Refund formula with the fee (R-REF-2) | `floor(paid × tier %) − fee`, never below zero. Confirm, and confirm whether the fee is also kept on automatic late-payment refunds (R-PAY-5), where the customer did nothing wrong. | Phase 6 |
| C-2 | Retention of payment and booking records | About 8 years, anonymised. Confirm with an accountant. | Phase 2 |
| C-3 | Birth details sent to Gemini | Send date, time and place of birth (the astrology needs them); never the name or contacts. | Phase 8 |
| C-4 | Maximum time a transcript is kept while the summary waits for quota | 7 days, then delete it and mark the summary FAILED. | Phase 8 |
| C-5 | Dispute deadline | 48 h after the slot end, which leaves at least 24 h after the last possible no-show report. | Phase 6 |

---

## 7. Conflicts with ARCHITECTURE.md, for the owner to resolve

CLAUDE.md says ARCHITECTURE.md wins when an instruction conflicts with it. The owner's decisions below conflict with it, so each needs an accepted ADR before ARCHITECTURE.md is changed. All four ADRs were **accepted on 2026-12-13 under delegated authority** and are marked for the owner's re-review.

1. **§6.1 and §5.3 A list email-based authentication, password storage and account recovery.** D-04 is Google sign-in only.
   - Under D-04, `PasswordResetToken`, `EmailVerificationToken` and any password credential are not needed.
   - Covered by ADR 0001.
2. **§2 and §7 require a separate, independently deployable worker process.** D-03 (Render free) has no free background worker, and a free web service sleeps.
   - Covered by ADR 0002.
3. **§8.2, §8.3, §8.4 and §6.5 assume Meet recording ingestion, audio transcription and recording storage.** D-06 and D-24 replace this with live browser transcription, no audio and no stored transcript.
   - The `recordings` and `transcription` modules and `integrations/transcription-providers/` are not needed; a smaller transcript-intake responsibility sits in `consultations`.
   - Covered by ADR 0003.
4. **§1.2, §4 and §5.3 B, D and J assume many astrologers, onboarding, verification, commissions and subscriptions.** D-08, D-14 and D-16 make ASTRA single-astrologer and owner-operated, with packs instead of subscriptions.
   - The `commissions` and `subscriptions` modules, astrologer onboarding and verification, and `availability` as a per-astrologer weekly schedule are not needed. Packs need an owning module (proposed: `payments`, or a small `packs` module, decided in Phase 2).
   - Covered by ADR 0004.
5. **Inconsistent ADR folder.** §17 shows `docs/decisions/`, while CLAUDE.md and the backend-architecture skill use `docs/architecture/decisions/`.
   - This repository uses `docs/architecture/decisions/`.
