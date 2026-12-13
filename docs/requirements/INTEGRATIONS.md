# ASTRA Backend — External Integrations (Phase 0)

Status: **Draft for review** · Phase 0 deliverable · Last updated 2026-12-13

Every external system ASTRA talks to is listed here with:
- its single responsibility;
- the adapter that wraps it;
- the data that crosses the boundary;
- its failure handling;
- its cost on the free-tier budget.

Business modules depend on the adapter interface only, never on a vendor SDK (ARCHITECTURE.md §8, backend-architecture skill).

> **Provider limits and prices change.** The figures here are from general knowledge and were **not** checked against provider pages in this session. Each one is marked *verify* and must be confirmed in Phase 1, before any provider is committed to.

Decision IDs (D-xx, OD-xx, C-x) refer to REQUIREMENTS.md.

---

## Summary

| # | Integration | Responsibility | Status of choice | Adapter (proposed path) |
| --- | --- | --- | --- | --- |
| 1 | Razorpay | Orders (bookings and packs), capture, fee recording, webhooks, refunds, reconciliation | **Decided** (D-11) | `src/integrations/razorpay/` |
| 2 | Google Identity (OAuth 2.0 / OIDC) | User sign-in, all roles | **Decided** (D-04) | `src/integrations/google/identity` |
| 3 | Google Calendar + Meet (owner's account) | Calendar event with a Meet link per confirmed booking | **Decided** (D-23) | `src/integrations/google/calendar` |
| 4 | Browser live transcription | Speech-to-text of each participant's own microphone, in the frontend | **Decided** (D-06); runs outside this repo | none in the backend: an intake API only |
| 5 | Gemini (free tier) | Summary, insights and report draft from the merged transcript | **Decided** (D-25) | `src/integrations/ai/` |
| 6 | Supabase Storage (free tier) | Private files: report PDFs, documents, database backups | **Decided** (D-12) | `src/integrations/storage/` |
| 7 | Gmail API (owner's account) | Notification emails | **Decided** (D-13) | `src/integrations/google/gmail` |
| 8 | Error monitoring | Exceptions from the API and worker | Sentry free (proposed) | `src/core/monitoring` |
| 9 | External cron / uptime pinger | Wake the sleeping API; trigger scheduled maintenance | **Decided** in principle (D-03); provider open | none (inbound HTTP) |
| 10 | Neon PostgreSQL | System of record and job queue (pg-boss) | **Decided** (D-02) | Prisma, pg-boss |
| 11 | Render | Hosting | **Decided** (D-03) | none |

**Removed by the owner's decisions:** a video provider other than Meet, a recording source, and a backend transcription provider (D-06, ADR 0003). No audio ever reaches the backend.

Common adapter contract:
- Plain async functions with normalised input and output.
- Every error is classified as `RETRYABLE` (network failure, 5xx, 429 or quota) or `PERMANENT` (4xx validation or auth).
- Timeouts are set explicitly.
- Raw provider payloads containing tokens or personal data are never logged.
- Each adapter has a fake implementation for tests. Tests never call a real provider by default.

---

## 1. Razorpay (payments)

**Responsibility:** money movement only. ASTRA's database is the record of booking, pack and refund state. Razorpay is the source of truth for whether money moved.

Two things are paid through Razorpay: a **single session** (a booking) and a **consultation pack** (D-16). Both use the same order, capture, webhook and reconciliation path; the order's `receipt` and `notes` identify which one it is.

| Operation | Direction | When | Notes |
| --- | --- | --- | --- |
| `orders.create` | ASTRA → Razorpay | After the booking or pack-purchase transaction commits | Amount in paise, INR, `receipt` = booking or pack-purchase ID, `notes` = that ID and its type only (no personal data). Never inside a DB transaction. |
| Checkout signature verification | Client → ASTRA | After checkout | HMAC-SHA256 of `order_id|payment_id` with the key secret, timing-safe comparison. |
| Webhooks: `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`, optionally `order.paid` | Razorpay → ASTRA | Asynchronous, may be duplicated, may arrive out of order | Raw-body HMAC with the webhook secret. Unique event ID (`x-razorpay-event-id`). Store first, then apply. Acknowledge 2xx quickly; heavy work goes to a job. |
| `payments.fetch` / `orders.fetchPayments` | ASTRA → Razorpay | Reconciliation job; fee recording | For orders stuck in `PENDING_PAYMENT`, and to read the payment's fee if the webhook did not carry it. |
| `payments.refund` | ASTRA → Razorpay | Refund job | Stable idempotency reference per refund row. Amount in paise. |
| `refunds.fetch` | ASTRA → Razorpay | Reconciliation | For refunds stuck in `PROCESSING`. |

**Fee recording (D-07).**
- The Razorpay fee for each payment is **deducted from every refund**, so it must be known before any refund is calculated.
- The captured payment entity carries a `fee` and a `tax` field in paise (*verify* the exact fields and whether `fee` already includes the GST in `tax`).
- The fee is stored on the payment row **at capture**, from the webhook payload or a `payments.fetch`. A refund is never calculated while the fee is unknown; the refund job waits and fetches it.
- Refund formula and its open questions: REQUIREMENTS.md R-REF-2 and C-1.

**Late capture (D-20).** A capture that arrives after the 10-minute hold re-confirms the booking if the slot is still free, otherwise it triggers an automatic refund with reason `LATE_CAPTURE` (BUSINESS-WORKFLOWS.md §5). Whether the fee is kept on that refund is C-1.

- **Secrets:** key ID, key secret and webhook secret, held in environment variables. They are never logged and never sent to the client, except the public key ID.
- **Failure handling:**
  - Order creation failure: the booking or purchase stays `PENDING_PAYMENT`, and "retry order" is available until the hold expires.
  - Webhook not delivered (for example while the API sleeps): Razorpay retries, and reconciliation catches anything still missing.
  - Refund failure: retry with backoff, then dead-letter with an admin alert.
- **Cost:** no fixed fee. Razorpay charges a per-transaction fee on each payment (a percentage plus GST; *verify* the current rate). Test mode is free and is used for every non-production environment.
- **Not used:** Razorpay Route, automated payouts, subscriptions. There is no commission or payout at all (D-08).

## 2. Google Identity (sign-in)

**Responsibility:** authenticate a person and return a verified Google identity. Nothing else.

- **Flow:** authorization code + PKCE, scopes `openid email profile`. ID token verified with Google's published keys (JWKS).
- **Data received:** `sub`, email, `email_verified`, name, picture.
- **Data stored:** `sub` (unique), email, name. ASTRA does not store Google access or refresh tokens for sign-in: they are not needed after the identity is verified.
- **Roles (D-14):** admin and astrologer roles come from environment allow-lists of email addresses, checked at sign-in and again at token refresh. Everyone else is a customer.
- **Failure handling:** Google unavailable → 503 and the user retries. Invalid state or nonce → 400 and an audit event.
- **Cost:** free.
- **Setup:** an OAuth client in a Google Cloud project; consent screen with basic scopes only. Basic scopes need no Google verification review (*verify*).
- **Separation** (ARCHITECTURE.md §8.2): sign-in **never** requests Calendar or Gmail scopes. Those belong to the owner's separate connection (§3 and §7 below).

## 3. Google Calendar + Meet (owner's account)

**Responsibility:** for each confirmed booking, create a Google Calendar event on the owner's calendar with a Meet link, and update or cancel it when the booking is rescheduled or cancelled (D-23). Meet recording is not used.

**Owner connection (shared with Gmail, §7).**
- The owner connects their Google account **once**, through a dedicated admin-only consent flow, separate from sign-in.
- Scopes: `https://www.googleapis.com/auth/calendar.events` for Meet, plus `https://www.googleapis.com/auth/gmail.send` for email. Requested together, so there is one connection to look after.
- The refresh token is stored **encrypted** in the database (key from the environment), in its own record (for example `GoogleConnection`), never logged and never returned by any API.
- If the token is revoked or expires, the connection is marked broken, admins are alerted, and Meet and email jobs wait (they are retryable, not dropped) until the owner reconnects.

**Risks to settle in Phase 1** (*verify* all):
- The Google Cloud OAuth app must be **in production ("published") status**. In "testing" status, refresh tokens expire after about 7 days, which would silently break Meet links and email.
- `calendar.events` and `gmail.send` are sensitive scopes. An unverified production app with sensitive scopes shows a warning screen and has a small user cap; since only the owner ever grants them, that may be acceptable without a Google verification review. Confirm before Phase 7.

**Adapter:** `createMeeting({ bookingId, start, end, title, attendees? }) → { eventId, meetUrl }`, `updateMeeting`, `cancelMeeting`.
- The event carries no birth details, summaries or contact details beyond what the owner chooses to add as attendees (proposed: no attendees; the link is delivered by ASTRA's own email and in-app notification).
- Conference creation uses a stable request ID per consultation (the old code used `astra-${bookingId}`), so a retried job cannot create two meetings.

**Failure handling:** an idempotent job, keyed per consultation, with retries and backoff. Admins and the astrologer are alerted if there is still no link within 2 h of the start (BUSINESS-WORKFLOWS.md §8).

**Cost:** free.

## 4. Browser live transcription (frontend, not this repo)

**Responsibility:** during a consented consultation, each participant's app turns **its own microphone** into text and sends timestamped segments to the backend (D-06, ADR 0003). The backend never receives audio.

- **Backend side** (this repo): the transcript-segment intake API, the merge job and the deletion rules (BUSINESS-WORKFLOWS.md §10, R-CON-3 to R-CON-5). There is no transcription adapter and no transcription provider account.
- **Frontend side** (out of scope here; listed so the risks are visible):
  - The likely engine is the browser's Web Speech API. In Chrome, speech recognition has historically **sent the audio to Google's servers** for recognition; newer versions may offer on-device recognition (*verify*). The consent text must say where speech is processed.
  - Browser support varies (Chrome and Edge, limited elsewhere), recognition stops on silence and must be restarted, and quality for Hindi and mixed Hindi-English is **unknown** (FREE-TIER-CONSTRAINTS.md).
  - Each side only hears itself, which is what lets the backend label speakers reliably.
- **Failure handling:** if no segments arrive, the consultation is marked `NO_TRANSCRIPT` and no AI job runs; the astrologer writes the report by hand (BUSINESS-WORKFLOWS.md §10).
- **Cost:** none to ASTRA.

## 5. Gemini (LLM, free tier)

**Responsibility:** from the merged, minimised transcript, produce a structured summary, key points, recommendations, follow-ups and a report draft (D-25, D-26).

- **Incumbent:** the old code used `gemini-2.0-flash` through `@google/generative-ai`. That model and SDK may be deprecated by now; the current free-tier model names and the current SDK must be confirmed in Phase 1 (*verify*).
- **Adapter:** `generate({ task, promptVersion, input, schema }) → { output (validated JSON), provider, model, usage{inputTokens, outputTokens}, latencyMs }`.
- **Data minimisation (R-AI-4):**
  - names, phone numbers, email addresses and other contact details are removed from the transcript before sending;
  - birth date, time and place are sent only if C-3 is confirmed; the name never is;
  - no payment data, no internal IDs beyond an opaque reference.
- **Privacy (D-25, ARCHITECTURE.md §10.3):** under Gemini's free-tier terms, submitted content may be used to improve Google's products and may be seen by human reviewers (*verify* the current terms). The owner accepted this; the **consent text must disclose it**, and consent is re-checked before each job.
- **Failure handling:**
  - Schema-invalid output: retry up to N times, then `FAILED` with a reason.
  - 429 or quota: `WAITING_QUOTA`, retried later with long backoff; visible to admins.
  - The transcript is deleted on success, or after the maximum hold (proposed 7 days, C-4) with `TRANSCRIPT_EXPIRED`.
  - Placeholder text is never stored as a successful result.
- **Cost:** free tier only (D-05). Token usage is recorded per job so the cost of a paid tier could be estimated later. At most about 93 sessions a month (CAPACITY-REQUIREMENTS.md), so volume is low; the per-minute and per-day request limits matter more than the monthly total.

## 6. Supabase Storage (object storage, free tier)

**Responsibility:** private binary storage for report PDFs, customer documents (if a later phase adds them) and database backups (D-12). **No audio.**

- **Requirements:** private buckets only; short-lived signed upload and download URLs issued after an authorization check; delete API; size and checksum recorded in the DB.
- **Buckets (proposed):** `reports` and `documents` for application files, and `backups`, reachable only with the service key.
- **Adapter:** `putObject`, `getSignedDownloadUrl`, `getSignedUploadUrl`, `deleteObject`, behind the `storage` adapter, so the provider can be swapped without code changes. Supabase also offers an S3-compatible endpoint (*verify*), which would keep the adapter generic.
- **Secrets:** the project URL and service-role key live in environment variables, used by the backend only, never sent to the client and never logged. Signed URLs are never logged.
- **Free-tier limits and risks** (*verify*, see FREE-TIER-CONSTRAINTS.md): about 1 GB of storage, an egress allowance, a per-file upload limit, and **free projects pause after about a week of inactivity**.
- **Retention:** a retention job deletes expired objects, then marks their rows deleted (BUSINESS-WORKFLOWS.md §13).

## 7. Gmail API (notification email)

**Responsibility:** deliver the notification emails in BUSINESS-WORKFLOWS.md §15, sent from the owner's Google account (D-13). In-app notifications are database rows and need no provider.

- **Connection:** the same owner connection as Calendar (§3), with the `gmail.send` scope. Messages are sent over HTTPS, so Render's possible block on outbound SMTP ports does not matter.
- **Adapter:** `sendEmail({ to, template, data, idempotencyKey }) → { providerMessageId }`.
- **Limits** (*verify*): roughly 500 recipients a day for a consumer Gmail account and about 2,000 for Google Workspace. Expected volume is far below that (a few emails per booking, at most 3 bookings a day), but a quota error must **delay** an email, never drop it.
- **Risks:**
  - The OAuth app must be published, or the refresh token expires in about 7 days (§3).
  - `gmail.send` is a sensitive scope (§3).
  - Sending from a personal account carries some deliverability risk (spam folders); the Meet link is also shown in-app so nothing depends on email alone.
- **Rules:** sent from jobs only; each attempt is recorded; idempotency key = event ID + channel + recipient; no secrets, summary text, birth details or long-lived signed URLs in email bodies.
- **Cost:** free.

## 8. Error monitoring

- **Proposed:** Sentry free plan. There is a monthly error-event quota (*verify*).
- **Scrubbing:** `beforeSend` removes authorization headers, cookies, request bodies on auth, payment, webhook and transcript-segment routes, and any summary or report content.
- Both API and worker roles report errors, tagged by role.

## 9. External cron / uptime pinger

**Responsibility:**
1. Keep the API awake during business hours, or wake it on a schedule.
2. Call an authenticated maintenance endpoint that runs due maintenance:
   - expire holds;
   - reconcile payments and refunds;
   - retry the outbox relay;
   - complete bookings with no report at slot end + 24 h, close dispute windows;
   - transcript expiry and retention cleanup.

- **Candidates** (all *verify*): cron-job.org (free, 1-minute granularity), UptimeRobot free plan (5-minute interval), GitHub Actions scheduled workflows (not reliable to the minute; may be delayed or skipped).
- **Security:** the maintenance endpoint requires a secret header, compared in a timing-safe way. It is rate-limited and only *triggers* idempotent work; repeated calls are harmless.
- See ADR 0002 (proposed) and FREE-TIER-CONSTRAINTS.md §2 for why this is needed.

## 10. Neon PostgreSQL

- **Responsibility:** system of record, constraints for every invariant (ARCHITECTURE.md §5.4), and the pg-boss job tables.
- **Connections:** use Neon's pooled connection string for the app, and the direct (unpooled) one for migrations. pg-boss compatibility with the pooler, which runs PgBouncer in transaction mode, must be tested in Phase 1, since pg-boss may need the direct connection (*verify*).
- **Cost:** free plan. Compute hours and storage limits are in FREE-TIER-CONSTRAINTS.md §3.

## 11. Render

- **Responsibility:** run the Node.js process. Health check at `/health`. Pre-deploy runs `prisma migrate deploy`.
- Constraints are in FREE-TIER-CONSTRAINTS.md §2.

---

## Integration responsibilities checklist (Phase 0 acceptance)

The criterion is "every external integration has a clear responsibility":

| Integration | Responsibility defined | Provider chosen |
| --- | --- | --- |
| Razorpay | Yes | Yes |
| Google sign-in | Yes | Yes |
| Google Calendar + Meet | Yes | Yes (D-23) |
| Browser live transcription | Yes (backend: intake only) | Yes (frontend engine to confirm outside this repo) |
| Gemini | Yes | Yes (D-25); model name to verify |
| Supabase Storage | Yes | Yes (D-12) |
| Gmail API | Yes | Yes (D-13) |
| Error monitoring | Yes | Proposed (Sentry) |
| External cron | Yes | No (provider) |
| Neon | Yes | Yes |
| Render | Yes | Yes |

All remaining provider facts marked *verify* are confirmed in Phase 1. The cron provider is chosen in Phase 1 with ADR 0002.
