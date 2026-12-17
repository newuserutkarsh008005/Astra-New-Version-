# Module ownership and dependency rules

Status: **Implemented (documentation)**, Phase 1, 2026-12-13.

This document applies ARCHITECTURE.md §4 and §4.1 to the reduced scope in ADRs 0001–0004 and `docs/requirements/REQUIREMENTS.md`. Where the two disagree, the ADRs win.

Only folders a phase needs are created (CLAUDE.md). The tree below is the target, not a scaffold.

## 1. Modules and what each owns

| Module | Owns (data, routes, jobs) | Phase | Notes |
| --- | --- | --- | --- |
| `auth` | Google sign-in, sessions, refresh tokens, stored Google tokens (encrypted) | 3 | ADR 0001: no passwords, no email verification or reset tokens. |
| `users` | `User` identity, role (from env allow-lists, D-14), status, deletion (D-30) | 3 (deletion: 6) | One account per Google identity. |
| `customers` | Customer profile, preferences, **birth charts** (D-15, several per customer) | 4 | Birth details are sensitive personal data. Phase 4 built birth charts; the customer's name, phone and time zone stay on `User` (`PATCH /users/me`), so there is no separate customer-profile table. |
| `astrologers` | The single owner-astrologer profile (bio, photo, languages) | 4 | ADR 0004: no onboarding, no verification, no listing of many astrologers. Specializations go in the bio. The photo (`photoObjectId`) waits for `documents` (Phase 9). |
| `services` | Consultation products and prices in paise (D-11) | 5 (N/A) | Corrected on 2026-12-14 to match §15, which puts services in Phase 5. **Not built in Phase 5:** there is one consultation product, priced by `AdminConfig.sessionPricePaise` (no default; ADR 0009), so a catalog module would hold nothing. Revisit if more products are added. |
| `packs` | Consultation packs, purchased credits, credit ledger (D-16, OD-26) | 5/6 | Corrected from 4/6 on 2026-12-14 to match §15. Provisional: its own module, not part of `payments`. REQUIREMENTS §7 item 4 left this to Phase 2, and this is that decision. A pack payment is still a `payments` order. |
| `availability` | Slot configuration (D-17), blocked dates and times, the booking window (D-18) | 5 | Corrected on 2026-12-14 to match §15 (Phase 5: services, availability and booking). Not a per-astrologer weekly schedule (ADR 0004). **Built in Phase 5:** versioned `AdminConfig`, `AvailabilityBlock`, slot listing. Booking occupancy is injected by the composition root so `availability` never imports `bookings` (ADR 0009). |
| `slots` | — | — | **Not created.** Slots are computed (ADR 0005): the hold is a `PENDING_PAYMENT` booking with `holdExpiresAt`, owned by `bookings`. The no-overlap invariant is the `booking_no_overlap` exclusion constraint. |
| `bookings` | Booking lifecycle, the one-time reschedule (D-21), cancellation | 5 | **Built in Phase 5:** reserve (10-minute hold), abandon, customer cancel and one free reschedule, astrologer cancel and reschedule proposal, admin list/view/cancel, expiry sweep, `/internal/maintenance/run`. Every write runs under the `BOOKING_SCHEDULE` advisory lock with sweep-on-write (ADR 0009). Payments (Phase 6) and packs (OD-26) join later. |
| `payments` | Razorpay orders, verification, webhooks, reconciliation | 6 | Webhooks are idempotent. |
| `refunds` | Refund lifecycle, tiers (D-07), admin override (D-22) | 6 | Formula C-1 is provisional. |
| `consultations` | Consultation lifecycle, consent, no-show and dispute reports (D-27), **transcript-segment intake** from the browser | 7 (Implemented) | Replaces the dropped `recordings` and `transcription` modules (ADR 0003). Transcript text is short-lived (C-4). |
| `meetings` | Google Meet link creation and updates | 7 | Through `integrations/google`. |
| `ai-processing` | Summary and insight jobs, processing versions, usage and quota tracking | 8 | Gemini free tier (D-25), queued when out of quota. |
| `consultation-intelligence` | Longitudinal customer insights built from summaries | 8 | Only summaries and insights are kept (D-24). |
| `reports` | Report generation and release (D-26) | 9 | |
| `documents` | Object references, signed URLs, access checks | 9 | Supabase Storage (D-12). No files in Postgres. |
| `notifications` | Email and in-app notifications, outbox consumers | 7 | Gmail API (D-13). |
| `reviews` | Customer reviews and post-moderation (D-28) | 9 | New: not in ARCHITECTURE.md §4.1. |
| `admin` | Admin operations across modules, audit log | 4 (user list, suspend, reactivate), 10 (the rest) | Calls other modules' public APIs only. Owns `admin_actions`. User moderation is §15 Phase 4's "administrative moderation" task. |
| `analytics` | Read-only business and operational reporting | 10 | Reads only. Never writes to other modules' tables. |

Phase numbers are ARCHITECTURE.md §15 phases, as planned on 2026-12-13 and corrected on 2026-12-14 where this table disagreed with §15 (see `docs/requirements/PHASE-4-COMPLETION.md`).

### Dropped from ARCHITECTURE.md §4.1

| Module | Why | ADR |
| --- | --- | --- |
| `recordings` | No recordings. Transcription happens live in the browser. | 0003 |
| `transcription` | No backend transcription provider. | 0003 |
| `integrations/transcription-providers` | Same. | 0003 |
| `commissions` | Single owner-astrologer, no platform fee. | 0004 |
| `subscriptions` | Replaced by `packs`. | 0004 |

### Infrastructure (not business modules)

| Folder | Holds |
| --- | --- |
| `src/config/` | `env.js` (the only place that reads `process.env`), `logger.js` |
| `src/core/` | Errors, middleware (`require-auth`, `require-role`, `rate-limit`), HTTP response and validation helpers, security primitives (`security/jwt.js`, `security/crypto.js`). No business rules. |
| `src/database/` | Connection pool, the Prisma client (`prisma.js`) and the DB-error-to-domain-error mapping (`errors.js`) and advisory-lock helpers (`locks.js`). Owns no tables: each Prisma model's owning module is in [docs/database/DATA-DICTIONARY.md](../database/DATA-DICTIONARY.md). |
| `src/integrations/` | Provider adapters: `google`, `razorpay`, `ai` (Gemini), `storage` (Supabase), `email` (Gmail) |
| `src/jobs/` | pg-boss setup, queue names, schedules (Phase 7; not created in Phase 5: expiry runs as sweep-on-write plus `POST /internal/maintenance/run`, ADR 0009) |
| `src/routes/` | Mounting of module routers under `/api/v1` |

## 2. Dependency rules

1. **Public entry point.** Each module exposes `src/modules/<name>/index.js`. Other modules import only from that file. They never deep-import another module's repository, internal helpers or Prisma queries.
2. **Layers inside a module:** `routes → controller → service → repository`.
   - Controllers handle HTTP only: parse, validate, call a service, send the response.
   - Services hold the business rules and open transactions.
   - Repositories hold data access, created only where they remove real duplication.
   - Controllers never call Prisma.
3. **`core/`, `config/`, `database/` and `integrations/` never import from `modules/`.** Modules may import from `core/`, `config/` and `database/`.
4. **Vendors behind adapters.** Modules depend on `integrations/<provider>` functions with normalised inputs, outputs and errors (retryable or permanent). They never import a vendor SDK.
5. **Transactions across modules.** The orchestrating service opens the transaction and passes the transaction client (`tx`) to the other module's public service function. It never writes another module's tables itself.
6. **Side effects through the outbox.** Emails, Meet links and AI jobs are triggered by an outbox row written in the same transaction, then processed by a job. Never by a direct external call inside a transaction.
7. **No cycles.** If A needs B and B needs A, move the workflow into an orchestrating service, or use an outbox event.
8. **Configuration.** Modules receive config values through function or factory arguments, or by importing the frozen config. They never read `process.env`.
9. **Dependency injection.** Dependencies (prisma, adapters, clock, logger) are passed as factory or function arguments, so tests can replace them. There is no DI container.

Rules 1 and 3 are checked by `test/architecture/boundaries.test.js` (added in Phase 3, when `users` became the second module). Code outside `modules/` (for example `src/routes/`) also imports a module only through its `index.js`.

**Lock pairing between `customers` and `bookings` (resolved in Phase 5: reserve takes `FOR SHARE` on the chart row inside its transaction).** Since Phase 4, deleting a birth chart takes `SELECT … FOR UPDATE` on the chart row and then refuses with 409 `CHART_IN_USE` if an upcoming booking (`PENDING_PAYMENT` or `CONFIRMED`, `endsAt` in the future) uses it. The booking that Phase 5 creates must, in the same transaction, take `FOR SHARE` (or a stronger lock) on the chart row it references. Otherwise a delete and a new booking can race. The foreign key `bookings.chartId` is `ON DELETE SET NULL` and the booking keeps `chartSnapshot`, so the database alone would not stop the delete; the lock pairing is what protects upcoming bookings.

## 3. Configuration by phase

`src/config/env.js` validates every variable at startup and exits with the names (never the values) of the invalid ones.

| Variable | Required from | Notes |
| --- | --- | --- |
| `NODE_ENV`, `PORT`, `LOG_LEVEL`, `TRUST_PROXY`, `DB_POOL_MAX` | Phase 1 | Have defaults. |
| `FRONTEND_ORIGIN`, `DATABASE_URL` | Phase 1 | Required. |
| `DIRECT_URL` | Phase 2 | Used by migrations. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `ADMIN_EMAILS`, `ASTROLOGER_EMAILS`, `GOOGLE_*` | Phase 3 | Format-checked now when present. |
| `RAZORPAY_*` | Phase 6 | |
| `MAINTENANCE_CRON_SECRET` | Phase 5 | Required in production (32+ chars); optional elsewhere, where the maintenance route answers 404 when it is unset. External cron (ADR 0002). |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Phase 8 | |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Phase 9 | |
| `SENTRY_DSN`, `APP_BASE_URL` | Optional | |
| `EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM` | Optional | Email via Brevo (ADR 0017). When `EMAIL_PROVIDER=brevo`, the key and sender are required. Unset means email deliveries are skipped. |

When a phase starts using a variable, it becomes required in `env.js` for that phase, and a test covers it.
