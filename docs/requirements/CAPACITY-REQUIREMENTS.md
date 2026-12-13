# ASTRA Backend — Capacity Requirements (Phase 0)

Status: **Draft for review** · Phase 0 deliverable · Last updated 2026-12-13

This document turns the user targets in ARCHITECTURE.md §2 and the owner's scope decisions into workload estimates. Those estimates drive:
- database and storage sizing;
- free-tier quota checks (FREE-TIER-CONSTRAINTS.md);
- the load and concurrency tests in Phase 10.

**Every number here, apart from the fixed targets in §1, is an estimate built on the assumptions in §2.** These are not measurements. Replace them with real figures once the platform has traffic. Provider quotas are cited only as *verify*; none were checked online while writing this.

Decision IDs (D-xx, C-x) refer to REQUIREMENTS.md.

---

## 1. Fixed targets and limits

| Target or limit | Value | Source |
| --- | --- | --- |
| Registered users at launch | 2,000 | ARCHITECTURE.md §2 |
| Registered users after one year | 10,000 | ARCHITECTURE.md §2 |
| Load test: simultaneous API users | 100 | ARCHITECTURE.md §2.1 |
| Load test: sustained throughput | 50 requests/s | ARCHITECTURE.md §2.1 |
| Load test: burst throughput | 100 requests/s | ARCHITECTURE.md §2.1 |
| Latency of ordinary DB-backed requests | p95 under 500 ms, excluding external provider latency | ARCHITECTURE.md §2.1 |
| Required correctness tests | Slot contention, duplicate webhooks, job retry and recovery | ARCHITECTURE.md §2.1 |
| Astrologers | **1, permanently** (the owner) | D-08 |
| Sessions per day | **At most 3** (14:00, 16:00, 18:00 IST), 1 hour each | D-09, D-17 |
| Bookable horizon | Day + 2 to day + 30, so at most about 87 open slots at any time | D-18 |

**The single most important capacity fact:** booking volume is capped by the schedule, not by the number of users. However many users sign up, there are **at most about 93 sessions a month and about 1,100 a year**. User growth raises browsing traffic and contention for slots; it does not raise the number of consultations, transcripts, AI jobs or reports.

---

## 2. Assumptions (owner to confirm or correct)

| ID | Assumption | Launch | One year | Notes |
| --- | --- | ---: | ---: | --- |
| A-1 | Slot occupancy | 60 % | 100 % | Capacity planning uses 100 % as the worst case |
| A-2 | Bookings that reach `COMPLETED` | 85 % | 85 % | The rest are cancelled, expired or no-shows |
| A-3 | Completed sessions with transcript consent | 60 % | 60 % | Consent is optional (D-10). Quota planning uses 100 % as the worst case. |
| A-4 | Daily active users | 10 % → 200 | 10 % → 1,000 | Most users browse; few can book |
| A-5 | API requests per daily active user per day | 75 | 75 | About 1.5 sessions × 50 requests. Deliberately generous. |
| A-6 | Share of a day's requests in the busiest hour | 10 % | 10 % | Evening peak in IST, and midnight IST when a new day opens (§3.2) |
| A-7 | Transcript length for 1 hour of speech, both speakers | ~9,000 words | same | Hindi or Hinglish uses more tokens and bytes than English |
| A-8 | Live transcript segments per hour, both speakers | ~700–1,500 | same | One segment every ~5–10 s per speaker (R-CON-4) |
| A-9 | Pack purchases per month | ~5 | ~15 | Each purchase is one Razorpay payment |
| A-10 | Emails per booking | ~6 | ~6 | Confirmation, Meet link, reminder, report ready, plus cancellations (BUSINESS-WORKFLOWS.md §15) |

---

## 3. Derived workload

### 3.1 Bookings and consultations

| Quantity | Launch (60 % occupancy) | Maximum (100 %) | How it is derived |
| --- | ---: | ---: | --- |
| Bookings per day | ~2 | 3 | D-17 × A-1 |
| Bookings per month | ~55 | ~93 | |
| Completed sessions per month | ~47 | ~79 | × A-2 |
| Sessions with a transcript per month | ~28 | ~79 (all consent) | × A-3, worst case 100 % |
| Bookings per year | ~650 | ~1,100 | |
| Razorpay payments per month (bookings paid directly, plus pack purchases) | ~60 | ~110 | Bookings paid by pack credit need no payment |

### 3.2 HTTP traffic

| Quantity | Launch | One year |
| --- | ---: | ---: |
| Requests per day | ~15,000 | ~75,000 |
| Average throughput | ~0.2 req/s | ~0.9 req/s |
| Busiest hour (A-6) | ~0.4 req/s | ~2 req/s |
| Short spike (10× the busiest hour) | ~4 req/s | ~20 req/s |

**Conclusion:** the §2.1 targets (50 req/s sustained, 100 req/s burst) are about 25× above the expected one-year peak. They stay as the test targets (ARCHITECTURE.md wins on conflicts), and they are a good safety margin. Raw throughput is not the hard part. The real risks are the **free-tier limits** (FREE-TIER-CONSTRAINTS.md) and **correctness when many customers want the same few slots** (§6).

**Slot opening is the contention point.** With only 3 slots a day, every new day that enters the window (at midnight IST, D-18) adds just 3 slots, and popular slots may be fought over. The slot-contention test (§6.2 C-1) models this directly.

On the Render free instance (low CPU share, 512 MB RAM, *verify*), 50 req/s may not be reachable. If the load test fails there but passes on a local machine of known size, record both results. Do not quietly lower the target. See §5.

### 3.3 Webhooks and background jobs

| Quantity | Per booking (estimate) | Maximum per day |
| --- | ---: | ---: |
| Razorpay webhook deliveries (payment and refund events, plus retries) | ~3 | ~10 |
| Outbox rows (confirmation, Meet creation, notifications) | ~4–6 | ~20 |
| pg-boss jobs (outbox relay, Meet, reminders, merge, AI, notifications) | ~8–12 | ~40 |
| Scheduled maintenance runs (holds, reconciliation, outbox, completion, retention) | — | ~100–300, depending on the cron interval |

This is a trivial load for pg-boss. The constraint is not job throughput. It is that **pg-boss polls the database continuously while a worker runs**, and that keeps the Neon compute awake (FREE-TIER-CONSTRAINTS.md §3).

### 3.4 Email (Gmail API, D-13)

| Quantity | Launch | Maximum |
| --- | ---: | ---: |
| Emails per day from bookings (A-10) | ~12 | ~18 |
| Other emails per day (pack receipts, refunds, admin alerts) | a few | ~10 |
| **Total per day** | **~15** | **~30** |

Login is Google-only (D-04), so there are no verification or password-reset emails. The Gmail sending limit is roughly 500 recipients a day for a consumer account (*verify*, INTEGRATIONS.md §7), so volume is **far below the cap**. The real email risks are the OAuth token (an app left in "testing" status loses its refresh token after about 7 days) and deliverability, not volume.

---

## 4. Transcript and AI volume against free quotas

### 4.1 Live transcript intake

There is no transcription provider and no audio (D-06, ADR 0003). The backend only receives text segments.

| Quantity | Per session | Maximum per day |
| --- | ---: | ---: |
| Segment requests (A-8) | ~700–1,500 | ~2,100–4,500 |
| Peak segment rate | ~0.2–0.4 req/s per session | One session at a time, since slots do not overlap |
| Transcript text (UTF-8; Devanagari uses 3 bytes a character) | ~60–150 KB | ~450 KB |

Segment requests are small, are rate-limited per session and are trivially within the §2.1 throughput targets. Segments are **temporary**: they are deleted once the summary succeeds (D-24), or after the maximum hold (C-4, proposed 7 days). At most about 21 sessions' transcripts exist at any time, about **3 MB at worst**.

If segment requests during a session turn out to cost too much Neon compute or too many Render requests, batching (for example one request every 15–30 s with several segments) is an option for the frontend contract, decided in Phase 7.

### 4.2 Gemini summary and report draft

| Quantity | Per session | Maximum per day | Maximum per month |
| --- | ---: | ---: | ---: |
| LLM calls (summary and structured extraction, possibly one call) | 1–2 | ~6 | ~160 |
| Input tokens (transcript, prompt, context; A-7) | ~15,000–30,000 per call | ~0.2 million | ~5 million |
| Output tokens | ~1,500–3,000 per call | ~20,000 | ~0.5 million |

Free Gemini tiers limit requests a minute, requests a day and tokens a minute (*verify*). At most about 6 calls a day is **very likely within a flash-class free tier**. The per-minute token limit matters more than the daily total, so the AI queue runs with concurrency 1. A quota error moves the job to `WAITING_QUOTA` (D-25); with this volume, a waiting job should drain within hours.

The free-tier privacy terms (submitted content may be used by Google) are a consent and disclosure issue, not a volume issue (D-25, INTEGRATIONS.md §5).

---

## 5. Storage growth

### 5.1 Object storage (Supabase Storage, D-12)

| Item | Size each (estimate) | Per month (maximum) | After one year |
| --- | ---: | ---: | ---: |
| Report PDF | ~0.2 MB | ~16 MB | ~200 MB |
| Customer documents (only if a later phase adds them) | ~2 MB | unknown | to measure |
| Database backup (`pg_dump`, compressed; §5.2) | ~10–30 MB | — | 14 kept: ~140–420 MB |
| Audio | **none** | — | — |

**Total after one year: roughly 0.35–0.65 GB.** That fits the Supabase free limit of about 1 GB (*verify*), but not indefinitely:
- report PDFs accumulate (about 200 MB a year);
- backups are the largest item, so keep few of them (proposed: 7 daily and 4 weekly), and monitor bytes used;
- alert at 70 % of the limit (§7).

Uploads and downloads go **directly between the client and storage through signed URLs**. No file passes through the Render process.

### 5.2 Database (Neon)

| Data | Row estimate after one year | Size estimate |
| --- | ---: | ---: |
| Users, birth charts, settings | ~10,000 users, ~15,000 charts | ~20 MB |
| Bookings, payments, refunds, pack purchases and credits, status history | ~1,100 bookings × ~10 rows | ~10 MB |
| Webhook events (raw payloads kept 90 days, *proposed*) | ~1,500 | ~5 MB |
| Outbox, in-app notifications, email log, audit log | ~50,000 | ~30 MB |
| pg-boss tables (archive kept 7 days) | rolling | ~10 MB |
| Transcript segments (temporary, §4.1) | rolling, ~21 sessions | ~3 MB |
| Summaries, insights and reports | ~1,000 × ~10 KB | ~10 MB |
| Indexes | — | ~30–50 % on top |

**Total after one year: roughly 0.1–0.15 GB**, well within the Neon free limit of about 0.5 GB (*verify*). The earlier risk of transcripts filling the database is gone, because transcripts are temporary (D-24). Short retention for webhook payloads, the pg-boss archive and notification logs is still required; the maintenance job owns it.

### 5.3 Connection budget

| Consumer | Connections (proposed limit) |
| --- | ---: |
| Prisma pool in the API (`connection_limit`) | 5 |
| pg-boss pool | 3 |
| Migrations, run at deploy on the direct connection | 1, short-lived |
| Admin or console session | 1 |
| **Total from one instance** | **~10** |

Set pool sizes explicitly. Prisma's default is derived from the CPU count and is unreliable on shared hosts. Neon's pooled endpoint accepts many client connections (*verify*), but pg-boss may need the direct connection (INTEGRATIONS.md §10). Phase 1 must test pg-boss through the pooler.

Running a load test at 100 simultaneous users must not open 100 database connections. Request concurrency is absorbed by the small pool, and pool wait time is a measured metric.

---

## 6. Load and concurrency test scenarios (for Phase 10)

These define the "agreed test workload" in ARCHITECTURE.md §2.1. Tool choice (for example k6 as a standalone binary, or autocannon) is made in Phase 10, and no dependency is added now. External providers are replaced by fake adapters, so latency figures exclude provider latency as §2.1 requires.

**Where to run:** an isolated staging database and instance, or a local machine of recorded size. Never run against production. Load tests on Neon use up free compute hours.

### 6.1 Throughput scenarios

Request mix for S-1 to S-3, derived from expected usage:
- 35 % browse the astrologer profile, prices, packs and reviews;
- 30 % view available slots;
- 15 % view my bookings, booking detail and reports;
- 10 % token refresh;
- 5 % create a booking (reserve a slot and create an order, or pay with a pack credit);
- 5 % other (birth charts, notifications).

| ID | Scenario | Pass criteria |
| --- | --- | --- |
| S-1 | 100 virtual users, the mix above, 10 minutes | Error rate under 1 %; p95 under 500 ms for DB-backed endpoints |
| S-2 | Constant 50 req/s, 10 minutes | Same as S-1; no growth in DB pool wait time; memory stable (no leak) |
| S-3 | Burst of 100 req/s for 60 s, then back to 10 req/s | No 5xx caused by pool exhaustion; recovers to S-2 latency within 30 s; rate limiter returns 429, not 500 |
| S-4 | Cold start: the first request after the service has slept (Render free) | Recorded and reported, not a pass/fail target. It is expected to be slow (FREE-TIER-CONSTRAINTS.md §2). |
| S-5 | One live session: two clients each post transcript segments every 5 s for 60 minutes, alongside S-1 at reduced rate | No segment lost or duplicated; segment p95 under 500 ms |

### 6.2 Correctness under concurrency

| ID | Scenario | Pass criteria |
| --- | --- | --- |
| C-1 | 50 customers reserve the same slot at the same time (models a new day opening at midnight IST) | Exactly 1 active hold. 49 receive a defined conflict error. No duplicate holds in the database. |
| C-2 | The same customer double-submits a reservation (same idempotency key) | One hold. The second call returns the same result. |
| C-3 | A booking for a blocked slot, or a slot outside the day + 2 to day + 30 window | Rejected by the server, whatever the client sends |
| C-4 | The same Razorpay webhook event delivered 10 times concurrently | One state transition, one outbox row, one fee record |
| C-5 | Webhooks out of order (`payment.failed` after `payment.captured`) | The payment stays `CAPTURED` |
| C-6 | Capture arrives after hold expiry | If the slot is still free, the booking is re-confirmed once. If it was taken, the booking stays `EXPIRED` and exactly one refund is requested (`LATE_CAPTURE`). |
| C-7 | Two concurrent refund requests whose sum is more than the captured amount | One succeeds. Total refunds never exceed the captured amount (database constraint). |
| C-8 | A job handler throws on its first 2 attempts | Retried with backoff. Succeeds once. The side effect happens exactly once. |
| C-9 | The worker process is killed in the middle of a job | The job becomes available again after its expiry and completes once. No duplicate email, Meet event or refund. |
| C-10 | The maintenance endpoint is triggered concurrently by two cron calls | Only one run does the work (advisory lock or singleton job). Both calls return success. |
| C-11 | Two bookings try to spend a customer's last pack credit at the same time | Exactly one succeeds. The credit balance never goes below zero (database constraint). |
| C-12 | The same transcript segment (same session, speaker and sequence number) is posted twice | Stored once |

C-1 to C-12 run in CI against a real PostgreSQL instance, not mocks, from the phase that introduces each feature. Phase 10 reruns them together.

---

## 7. Monitoring needed to validate these estimates

From Phase 1 onward, record enough to replace the assumptions in §2 with measurements:
- request count and latency per route;
- DB pool wait time;
- jobs created, completed, failed and retried per queue, and jobs in `WAITING_QUOTA`;
- webhook events per type;
- tokens per AI job (input and output);
- transcript segments per session;
- emails sent per day against the Gmail limit;
- Supabase Storage bytes used, with an alert at 70 % of the free limit;
- database size;
- **Neon compute hours used this month (mandatory, checked daily).** Alert at 70 % of the free allowance, because running out suspends the database: a full outage (FREE-TIER-CONSTRAINTS.md §3).

No paid monitoring is used: provider dashboards, structured logs and a periodic admin metrics endpoint are enough (FREE-TIER-CONSTRAINTS.md §6).

Review these estimates when registered users reach 5,000, when the slot schedule changes (D-17), or when any free quota passes 70 % for a month.
