# ASTRA Backend — Free-Tier Constraints (Phase 0)

Status: **Draft for review** · Phase 0 deliverable · Last updated 2026-12-13

This document covers:
- what the chosen free tiers allow (D-02, D-03, D-12, D-13, D-25), and the candidate free tiers for the remaining services;
- how those limits collide with ASTRA's workload (CAPACITY-REQUIREMENTS.md);
- which design rules follow from that;
- what Phase 1 must measure before anything is final.

> **Every provider figure in this document is marked *verify*.** These figures come from the providers' published plans as I last knew them. None were checked online while writing. Free plans change often (ARCHITECTURE.md §11). Phase 1 task V-1 (§11) confirms each figure on the provider's pricing page and records the date checked.

Decision IDs (D-xx, OD-xx, C-x) refer to REQUIREMENTS.md.

---

## 1. Summary of the chosen and candidate services

| Need | Choice or candidate | Status |
| --- | --- | --- |
| API hosting | Render free web service | Chosen (D-03) |
| Background work | pg-boss in the same Render process, triggered by an external cron | Proposed in ADR 0002. Conflicts with ARCHITECTURE.md §2/§7 (REQUIREMENTS.md §7). |
| PostgreSQL | Neon free | Chosen (D-02) |
| Object storage (report PDFs, backups) | Supabase Storage free, private buckets | Chosen (D-12) |
| Scheduled triggers | cron-job.org (UptimeRobot as a fallback) | Proposed; provider still open |
| Error monitoring | Sentry free | Proposed |
| CI | GitHub Actions | Proposed |
| Email | Gmail API from the owner's Google account, plus in-app notifications | Chosen (D-13) |
| Video meeting | Google Meet, created through the owner's Google Calendar | Chosen (D-23, ADR 0003). Free. |
| Transcription | **None in the backend.** Live transcription runs in the frontend; the backend receives text only. | Chosen (D-06, ADR 0003) |
| LLM (summary and report draft) | Gemini API free tier | Chosen (D-25) |
| Payments | Razorpay | Not free: a fee on every transaction (§10) |

---

## 2. Render free web service

| Limit (*verify*) | Value | Effect on ASTRA |
| --- | --- | --- |
| Sleep | Spins down after ~15 min with no inbound HTTP traffic | A sleeping service runs no pg-boss workers, timers or schedules. Nothing runs until a request arrives. |
| Cold start | ~30–60 s on the first request after sleeping | The first user of a quiet period waits. Webhooks and cron calls may time out on that first request (§7). |
| Instance hours | ~750 free hours a month per workspace | One always-on service (~720 h) fits. A second free service, such as a separate worker web service, does not. |
| Background workers and cron jobs | Not available on the free plan | **No free separate worker process.** This conflicts with ARCHITECTURE.md §2/§7 (OD-15, ADR 0002). |
| CPU and memory | ~0.1 CPU share, 512 MB RAM | Never buffer large files in memory. Small DB pools. Set the Node heap limit below the container limit. |
| Filesystem | Ephemeral; wiped on every deploy or restart | Nothing is stored on local disk. Report PDFs and backups go to Supabase Storage. |
| Outbound SMTP | Ports 25, 465 and 587 blocked on the free plan | No impact: email uses the Gmail **HTTPS API** (D-13), not SMTP. |
| Restarts | The platform may restart free instances at any time | Graceful shutdown on SIGTERM. Jobs must survive being interrupted (C-9). |
| Bandwidth | Monthly outbound cap (~100 GB) | Fine. There is no audio, and files move through signed URLs, not through the API. |
| Intended use | Free instances are described as for hobby or testing use | §8 criterion 9: confirm that commercial use is allowed. Also confirm that keeping an instance awake with an external pinger is permitted. |

**Consequence for webhooks:** a Razorpay webhook that reaches a sleeping instance may time out. Razorpay retries failed deliveries (*verify* schedule). The client-side payment verification callback and the reconciliation job (BUSINESS-WORKFLOWS.md §5) mean no webhook is ever the only path to a correct state.

**Consequence for live sessions:** during a session both clients post transcript segments every few seconds (CAPACITY-REQUIREMENTS.md §4.1), so the instance stays awake for the whole hour. A cold start can only hit the first segment of a session; the frontend must retry segments (R-CON-4), and segment intake is idempotent (C-12).

---

## 3. Neon free PostgreSQL

| Limit (*verify*) | Value | Effect on ASTRA |
| --- | --- | --- |
| Storage | ~0.5 GB per project | **Not a risk.** About 0.1–0.15 GB after one year, because transcripts are temporary (D-24, CAPACITY-REQUIREMENTS.md §5.2). Retention jobs for webhook payloads, the pg-boss archive and logs are still required. |
| Compute | ~100 CU-hours a month per project. The smallest compute is 0.25 CU. | **Always-on at 0.25 CU uses about 180 CU-hours a month. That is more than the free allowance.** |
| Scale to zero | Suspends after ~5 min with no queries. Cannot be disabled on the free plan. | First query after suspend has a cold start of under 1 s (*verify*). |
| Over quota | Compute is suspended until the next billing period | **Complete outage of the API and the worker.** This is the most serious free-tier risk. |
| Connections | Pooled endpoint (PgBouncer, transaction mode) and a direct endpoint | Prisma uses the pooled endpoint. Migrations use the direct one. pg-boss on the pooler is unconfirmed (V-4). |
| Point-in-time restore | Short history window on the free plan (hours to about 1 day) | Not enough as the only backup. A daily logical backup is needed (§9 M-10). |
| Egress | Monthly cap of a few GB | Fine for API traffic. Avoid large exports. |

### 3.1 The key conflict: pg-boss polling against compute hours

pg-boss workers poll their queues every few seconds. While any worker is running, Neon **never reaches its 5-minute idle threshold**, so compute runs 24/7. On top of that, the external cron (§7) is meant to keep Render awake. Together they produce an always-on database, which is estimated to exceed the free compute allowance (about 180 CU-hours needed against about 100 free, *verify*).

Live sessions add a little: at most 3 hours a day of segment traffic (about 90 hours a month at full occupancy), during which Neon is awake anyway. That fits within the allowance only if the database is allowed to sleep the rest of the time.

**This must be resolved in Phase 1 by measurement, through ADR 0002.** The candidate modes are:

| Mode | How it works | Neon compute | Job latency |
| --- | --- | --- | --- |
| A. Always polling | pg-boss workers run whenever the API is up, and the cron keeps the API up | ~100 % awake. **Likely over quota.** | Seconds |
| B. Cron-drained (recommended to test first) | No permanent polling. Each cron call to `POST /internal/maintenance/run` starts a bounded drain: `boss.fetch()` handles due jobs for up to N seconds, then stops. Enqueuing during a user request can also start a short drain. | Awake for about 5 min after each trigger or user request. Cron every 15 min at night and every 5–10 min in the daytime needs to be measured. | Up to one cron interval (5–15 min) |
| C. Polling while awake | Start pg-boss workers on boot. Stop them after X minutes with no HTTP traffic and no due jobs. Let Render and Neon sleep. | Follows real traffic | Seconds while busy; up to one cron interval when idle |

Every mode has to accept that **ASTRA's correctness cannot depend on a job running on time** (§9 M-1). Job latency of a few minutes is acceptable for:
- reminders (sent ahead of time, so the window absorbs the delay);
- notifications;
- the AI pipeline;
- reconciliation.

Meet link creation is the one job with a deadline: it must finish well before the session. It is enqueued at confirmation (days ahead, because of the day + 2 rule in D-18), and an alert fires if a booking has no Meet link 2 hours before the start (INTEGRATIONS.md §3).

---

## 4. Object storage (Supabase Storage, D-12)

Needed volume after one year: about 0.35–0.65 GB, mostly backups and report PDFs, with no audio (CAPACITY-REQUIREMENTS.md §5.1).

| Limit (*verify*) | Value | Effect on ASTRA |
| --- | --- | --- |
| Storage | ~1 GB on the free plan | Fits year one, but not indefinitely. Keep few backups (7 daily and 4 weekly, proposed). Alert at 70 %. |
| Egress | A few GB a month | Fine: PDFs are small and downloaded rarely |
| Inactivity pause | Free projects pause after about 1 week of inactivity | A paused project serves no files. **Check what counts as activity** (V-8): daily backup uploads and signed-URL API calls may or may not keep it active. If they do not, a light scheduled API call is needed, or this choice must be revisited. |
| Max file size | ~50 MB per file on the free plan | Fine for PDFs. Compressed backups must stay under it, or be split. |
| Access | Private buckets with signed URLs | Buckets `reports`, `documents` and `backups` are private. Backups go in their own bucket, which the API's signed-URL code never touches. |

**Rules:**
- Uploads and downloads go directly between the client and storage, through signed URLs that expire in minutes. No file bytes pass through the API (M-4).
- Retention deletion is done by a maintenance job, not left to the client.
- Business modules call the `storage` adapter interface, never the Supabase SDK. Keep the adapter interface S3-compatible in shape (put, signed get, signed put, delete), so a move to R2 or B2 remains an exit if Supabase's limits or pause behaviour become a problem.

---

## 5. AI, email and browser-transcription quotas

| Service (*verify*) | Free-tier shape | Constraint |
| --- | --- | --- |
| Gemini API (summary and report draft, D-25) | Per-model limits on requests a minute, requests a day and tokens a minute | **Volume is fine:** at most about 6 calls a day (CAPACITY-REQUIREMENTS.md §4.2). The issue is privacy: free-tier content may be used by Google to improve its products. Requires a clear disclosure at consent time and PII stripping before the call: names and contact details are never sent; birth details are (C-3). |
| Gmail API (D-13) | ~500 recipients a day for a consumer account, ~2,000 for Google Workspace; per-user rate limits | **Volume is fine:** about 15–30 emails a day (CAPACITY-REQUIREMENTS.md §3.4). The real risks are the OAuth token and deliverability, below. |
| Google OAuth app (Calendar and Gmail scopes) | Sensitive scopes (`calendar.events`, `gmail.send`) | While the OAuth app is in **testing** status, refresh tokens expire after about 7 days, which would break Meet creation and email silently. The app must be **published** (production status). Sensitive scopes may need Google's verification; for a single internal owner account the unverified-app warning may be acceptable (*verify*, V-10). |
| Browser live transcription (frontend, D-06) | No backend quota | Not a backend cost, but a product risk: recognition quality, Hindi and Hinglish support, and browser support are uncertain, and Chrome's Web Speech API may send audio to Google's servers. The disclosure must say so. If no segments arrive, the consultation is marked `NO_TRANSCRIPT` and the astrologer writes the report by hand (BUSINESS-WORKFLOWS.md §10). |

There is no transcription provider, so there is no audio-minute quota.

**Rule:** every quota-bound queue (`ai-processing`, `notifications`):
- has a daily budget configured in the environment;
- moves jobs to `WAITING_QUOTA` on a quota error or when the budget is used up;
- never fails or blocks a booking or payment because of a quota.

---

## 6. Monitoring, logging and CI

| Service (*verify*) | Free-tier shape | Constraint |
| --- | --- | --- |
| Sentry (Developer plan) | ~5,000 errors a month, 1 user, ~30-day retention | Use sampling and filtering so one noisy error cannot use the whole quota. Scrub tokens, payment data, transcript text and signed URLs (INTEGRATIONS.md §8). |
| Render logs | Short retention on the free plan | Structured JSON logs. Anything that must be kept (audit, payments) goes in the database, not in logs. Transcript text is never logged. |
| GitHub Actions | Unlimited for public repositories; ~2,000 min a month for private ones | Tests run against a Postgres service container. Keep each CI run to a few minutes. A scheduled backup workflow (M-10) also uses minutes. |
| Metrics | No free metrics stack is required | An admin-only metrics endpoint plus provider dashboards cover CAPACITY-REQUIREMENTS.md §7 |

---

## 7. External cron

| Candidate (*verify*) | Shape | Constraint |
| --- | --- | --- |
| cron-job.org | Free, schedules down to 1 minute, custom headers, request timeout of ~30 s | A cold start can exceed the timeout. That call fails but still wakes the instance, and the next call succeeds. |
| UptimeRobot | Free, 5-minute interval, monitoring | A good fallback and also gives uptime alerts. Custom-header support on the free plan needs checking. |
| GitHub Actions `schedule` | Free | Can be delayed or skipped under load. Do not use it for anything time-sensitive. Fine for a daily backup. |

**Endpoint contract** (ADR 0002):
- `POST /internal/maintenance/run`;
- a secret header compared in a timing-safe way;
- rate-limited;
- returns `202` immediately and does its work asynchronously within a bounded time;
- a singleton, so two concurrent calls do the work once (C-10);
- every task it triggers is idempotent and catches up on missed runs.

---

## 8. ARCHITECTURE.md §11.3 selection criteria

| # | Criterion | Render free | Neon free | Supabase Storage free | cron-job.org | Sentry free | GitHub Actions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Genuinely free for the intended use | Yes, within the hours | Yes, **if compute is controlled (§3.1)** | Yes, within ~1 GB, **if the project does not pause (§4)** | Yes | Yes, within quota | Yes |
| 2 | Persistent Node.js worker | **No.** Sleeps; no worker type. | n/a | n/a | n/a | n/a | n/a |
| 3 | Reliable scheduled jobs | Only when triggered from outside | n/a | n/a | Yes, to the minute | n/a | Unreliable timing |
| 4 | Enough PostgreSQL connections | n/a | Yes, with small pools and the pooler (V-4) | n/a | n/a | n/a | n/a |
| 5 | Storage for reports and backups | No (ephemeral) | Not for files | Yes, with backup retention limits | n/a | n/a | n/a |
| 6 | Backups and restore | n/a | Short PITR only, so M-10 is needed | Holds the backup files (separate bucket) | n/a | n/a | Runs `pg_dump` |
| 7 | Secrets and environment variables | Yes | n/a | Service key (server only) | Header secret stored at the provider | DSN | Encrypted secrets |
| 8 | Automated deployment | Yes, Git auto-deploy and pre-deploy command | Migrations from deploy | n/a | n/a | n/a | Yes |
| 9 | Commercial use allowed | **To confirm** | To confirm | To confirm | To confirm | To confirm | Yes |
| 10 | What happens when quota is exceeded | Service suspended for the month (hours) | **Compute suspended: full outage** | Uploads fail; project may be restricted | Jobs stop | Events dropped | CI blocked |

A **yes** here is still provisional until V-1 confirms the current terms.

---

## 9. Design rules that follow from these constraints

These are requirements for Phases 1–10.

| ID | Rule | Why |
| --- | --- | --- |
| M-1 | **Time-based correctness never depends on a job.** Slot holds carry `expiresAt`. Availability and reservation queries treat expired holds as free, both at read time and in the exclusion constraint's partial predicate or equivalent. The expiry job only tidies up. | The API or worker can be asleep for many minutes |
| M-2 | Scheduled work selects by **state, not by time window**. For example, reconciliation looks at "all `PENDING_PAYMENT` older than N min", not "created in the last 5 min". Missed runs then catch up automatically. | Cron calls can be skipped, delayed or time out |
| M-3 | The maintenance endpoint follows the contract in §7 | Wake-up calls can overlap and be retried |
| M-4 | No file bytes pass through the API. Signed URLs only. | 512 MB RAM, bandwidth, request timeouts |
| M-5 | Explicit, small DB pools (CAPACITY-REQUIREMENTS.md §5.3). Pool wait time is logged. | Neon connections, low CPU |
| M-6 | Retention jobs for webhook payloads, the pg-boss archive, notification logs, temporary transcript segments (D-24, C-4) and old backups | Neon 0.5 GB, Supabase ~1 GB, privacy |
| M-7 | Quota-aware queues with `WAITING_QUOTA` and daily budgets (§5) | Free AI and email caps |
| M-8 | Stream large data such as backups. Set the Node heap limit (for example `--max-old-space-size=384`). | 512 MB container |
| M-9 | Graceful shutdown: on SIGTERM, stop accepting requests, stop pg-boss and let in-flight jobs finish or expire safely | Free instances restart and sleep |
| M-10 | A daily logical backup (`pg_dump`) through a GitHub Actions schedule, encrypted, to the private Supabase `backups` bucket, kept 7 daily and 4 weekly (proposed). A restore drill in Phase 10. | Neon free PITR is short |
| M-11 | Quota-exhaustion behaviour is documented per provider in the Phase 10 runbook (criterion 10) | Avoid surprise outages |
| M-12 | Webhook handlers are fast: verify, store the event, enqueue, return `200`. No provider calls inside the request. | Cold start plus provider timeout |
| M-13 | Google refresh tokens (owner connection) are stored encrypted and checked daily; a failed refresh raises an admin alert rather than failing silently | Meet creation and email depend on one token |

---

## 10. Costs that are not free (ARCHITECTURE.md §11.5)

A free hosting tier does not make the whole system free. These costs exist or may appear:

| Item | Cost | Notes |
| --- | --- | --- |
| Razorpay | A percentage fee on each transaction, plus GST on the fee (*verify* the current rate) | Unavoidable. The fee is recorded at capture and **deducted from every refund** (D-07); the exact formula is C-1. There is no commission, because there is one owner-astrologer (D-08). |
| LLM beyond the free quota | Per token | D-25 allows no paid usage; at about 6 calls a day this is not expected. Quota errors wait (`WAITING_QUOTA`). |
| Transcription | None | Done in the browser (D-06). |
| Video | None | Google Meet through the owner's calendar (D-23). |
| Email beyond the Gmail cap | A Google Workspace subscription (raises the cap to ~2,000 a day) | Not expected at ~30 emails a day |
| Storage beyond ~1 GB | A Supabase paid plan, or a move to R2/B2 | Avoided by limiting backup retention (§4) |
| Never-expiring pack credits (D-16) | An open-ended liability | Unused credits are owed sessions with no end date. This is a business and accounting cost, not a hosting cost; the owner accepts it. |
| Custom domain | Yearly registrar fee | Optional. The `onrender.com` subdomain is free. A stable domain makes OAuth redirect URIs and webhook URLs easier to manage. |
| Neon or Render paid plan | Monthly | Only if §3.1 cannot be solved within the free tier. That would need an owner decision, because it changes NFR-3. |
| Professional advice (GST, DPDP) | Fees | OD-08, NFR-8. Outside engineering. |

---

## 11. Phase 1 validation checklist

Phase 1 must complete these and record the results (with dates) in this document or in ADR 0002, before Phase 1's acceptance criteria are met.

| ID | Validation | Output |
| --- | --- | --- |
| V-1 | Confirm every *verify* figure in this document against current provider pricing pages and terms, including commercial use and Render's position on keep-alive pingers | An updated table with the date checked |
| V-2 | Deploy a minimal API to Render free. Measure the sleep timer and cold-start time. | Measured figures |
| V-3 | Run each worker mode (A, B, C in §3.1) for at least 48 hours and read the Neon compute usage | Chosen mode with figures. Finalizes ADR 0002. |
| V-4 | Test pg-boss against Neon's pooled endpoint and the direct endpoint (job fetch, completion, scheduling, singleton jobs) | Which connection string pg-boss uses |
| V-5 | Check cron-job.org behaviour when the call lands on a cold start (timeout, retry) | Cron schedule and timeout settings |
| V-6 | Send a Razorpay test-mode webhook to a sleeping instance and confirm the retry behaviour | Confirmed retry schedule |
| V-7 | Confirm outbound HTTPS from Render to Google Calendar (Meet creation), Gmail API, Gemini and Razorpay. Confirm SMTP is blocked. | Pass or fail per provider |
| V-8 | Upload and download a PDF and a 30 MB file through Supabase signed URLs, then delete them. Find out what keeps a free project from pausing. | Signed-URL flow confirmed; pause behaviour recorded |
| V-9 | Run a backup with `pg_dump` from GitHub Actions and restore it into a fresh Neon branch | Backup runbook draft (M-10) |
| V-10 | Publish the Google OAuth app (production status) with `calendar.events` and `gmail.send`; connect the owner account and confirm the refresh token still works after more than 7 days | Token lifetime confirmed; verification needs recorded |
| V-11 | (Informational, frontend-owned) Trial browser live transcription in Hindi and Hinglish on the target browsers | Quality notes that inform the consent text and `NO_TRANSCRIPT` handling |

Until V-3 is done, **no ASTRA design may assume an always-on worker or an always-on database.**
