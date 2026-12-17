# ASTRA Platform — Phase 0 Audit & Implementation Plan

Date: 2026-12-17 · Status: **Proposed, awaiting approval** · No code written.
Sources (read-only): `docs/api/API.md`, `docs/api/CONVENTIONS.md`, `src/**/routes` (route inventory), `docs/architecture/decisions/0004-single-owner-astrologer-scope.md`, `src/modules/reviews/service.js`.

## 0. Critical finding: the backend has one astrologer

ADR 0004 (accepted 2026-12-13) says ASTRA has **one astrologer, permanently, and that astrologer is the owner**. It explicitly removes "astrologer search, ranking and reviews comparing astrologers". There is no astrologer list, no astrologer id and no per-astrologer price, rating, specialization or experience. `GET /astrologer` returns only `{ displayName, bio, languages, updatedAt }`.

So the brief's pages B (Explore Astrologers with search, filters and sort), "featured/recommended astrologers" and "Select astrologer" (booking step 1) **cannot be built honestly**. The brief forbids fake astrologers. The plan below adapts them like this:

| Brief item | Proposed honest version |
|---|---|
| B. Explore Astrologers | **Removed.** "Astrologers" in the nav goes to the single **Astrologer Profile** (C). |
| Featured / recommended astrologers (Home) | One "Your astrologer" card built from `GET /astrologer` plus the review summary. |
| Booking step "Select astrologer" | Skipped. The flow starts at "Choose chart". |
| Filters: specialization, experience, price, rating | Not available. Price comes from `GET /availability/config`. The rating is the aggregate from `GET /reviews`. |

**Decision needed from you:** accept this adaptation, or ask the backend owner to reopen ADR 0004. That would be backend work and is out of my scope.

## 1. Implemented pages

| Page | State |
|---|---|
| Landing (`/`) | Done and **frozen**. Cinematic R3F scroll story, no-WebGL fallback (`StaticCosmos`), Lenis, GSAP. 17 tests pass. |

Nothing else exists: no router, no API client, no auth, no app shell.

## 2. Incomplete pages

None. The landing CTAs ("Begin" and similar in `chrome/Chrome.jsx`) currently lead nowhere useful. In Phase 1 they are wired to `/sign-in` or `/home` without changing how they look.
Known landing issue, reported only and not fixed because the landing is frozen: at 390 px the closing headline of the journey chapter sits under the header.

## 3. Missing pages (all to build)

| Route | Page | Role | APIs |
|---|---|---|---|
| `/sign-in` | Sign in with Google | Public | `POST /auth/google/start` |
| `/auth/callback` | OAuth return | Public | `POST /auth/google/callback` |
| `/home` | Home dashboard | C | `/users/me`, `/consultations`, `/bookings?limit=5`, `/customers/me/charts`, `/astrologer`, `/reviews`, `/me/notifications` |
| `/astrologer` | Astrologer profile and reviews | Public | `/astrologer`, `/reviews`, `/availability/config`, `/availability/slots` (next opening) |
| `/charts`, `/charts/new`, `/charts/:id`, `/charts/:id/edit` | Birth charts CRUD | C | `/customers/me/charts*` |
| `/book` (steps in the URL: `?step=`) | Booking flow | C | `/availability/config`, `/availability/slots`, `/customers/me/charts`, `POST /bookings`, `/bookings/:id/abandon` |
| `/book/:bookingId/pay` | Payment summary and checkout | C | `POST /payments/orders`, Razorpay Checkout, `POST /payments/verify`, poll `GET /bookings/:id` |
| `/book/:bookingId/confirmed` and `/failed` | Result screens | C | `GET /bookings/:id` |
| `/consultations` | Upcoming, completed, cancelled tabs | C | `/consultations`, `/bookings?status=` |
| `/consultations/:id` | Detail: consent, join, reschedule, cancel, proposal, summary, reports, review | C | `/consultations/:id`, `…/consent`, `/bookings/:id/*`, `…/intelligence`, `…/reports`, `/reports/:id/download`, `POST /bookings/:id/review` |
| `/consultations/:id/room` | Pre-join "room" | C | `/consultations/:id` (`meetReady`, `meetJoinUrl`) |
| `/history` | AI timeline across sessions | C | `/me/consultation-history` |
| `/notifications` | Notification list | C | `/me/notifications`, `…/:id/read` |
| `/account` | Profile, timezone, phone, sessions, logout | Any | `/users/me`, `/auth/sessions`, `/auth/logout`, `/auth/logout-all` |
| `*` | 404 | — | — |

Astrologer and admin consoles exist in the API but are **out of scope** for this customer-journey brief. They can be proposed later.

## 4. Existing API integrations (verified against route files)

- **Auth:** Google OAuth only. There is no email or password auth, so the auth screens are a single "Continue with Google" button plus callback, error and disabled states. The access token is kept in memory. The refresh token rotates and must be single-flighted across tabs (BroadcastChannel plus a lock). A 401 triggers one refresh, then a retry.
- **Charts:** full CRUD. 409 `CHART_IN_USE` on delete.
- **Availability:** computed slots (3 a day, D+2 to D+30), config (price in paise, hold minutes, refund tiers).
- **Bookings:** hold, abandon, cancel, reschedule (one free), accept or decline a proposal. 409 `ACTIVE_HOLD_EXISTS` returns the existing `bookingId`, so the flow resumes it.
- **Payments:** Razorpay order, Checkout, verify. Confirmation is shown only when `bookingStatus === "CONFIRMED"`; otherwise poll the booking. The webhook is server-only.
- **Consultations:** Google Meet link (`meetJoinUrl`, gated by `meetReady`), consent scopes (TRANSCRIPTION, AI_PROCESSING), AI intelligence, reports with signed download, reviews, notifications.
- **Conventions:** `{data, meta}` envelope, `error.code` switch, strict bodies (no extra fields), cursor pagination, 429 with `Retry-After`, paise money, UTC times.

## 5. Missing API dependencies (documented, not implemented)

| # | Need | Impact | Frontend behaviour |
|---|---|---|---|
| M1 | Multi-astrologer list, search, filters, specialization, experience, per-astrologer rating (ADR 0004) | Page B and the "select astrologer" step | Removed (see §0) |
| M2 | **Chart calculation** (planets, houses, chart wheel) | Chart detail has only the stored birth data | Show birth details and a clear "Chart reading happens in your consultation" note. No generated chart. |
| M3 | **Consent `textVersion` source.** `POST /bookings` and `PUT …/consent` require it, but no endpoint publishes the current consent text or version. | Booking consent step | Blocker to confirm: I propose a frontend constant (`consent-v1`) with the consent copy in the frontend. **This needs backend or owner sign-off** on the wording and version string. |
| M4 | Astrologer photo or avatar, specializations, years of experience | Profile richness | Show only `displayName`, `bio`, `languages`. Typographic monogram, no stock photo. |
| M5 | Embedded video | Room page | Not built (fake calls are forbidden). The room is a pre-join lobby that opens Google Meet in a new tab. |
| M6 | Payment status for a booking without verify (e.g. a payments list) | Payment history in Account | Derived from booking status only. No receipts page. |
| M7 | Packs (D-16), referenced in the ADR but no endpoint | — | Not shown |
| M8 | Place geocoding (lat, long, timezone from `placeText`) | Chart form | Free-text place. Lat/long and timezone optional and manual, or left null. No third-party geocoder unless approved (cost or privacy). |
| M9 | `CORS FRONTEND_ORIGIN` and the Google OAuth redirect must include the frontend callback URL | Sign-in works locally | Config handled by the backend owner. I document the needed values (`http://localhost:5173/auth/callback`). |

## 6. Reusable components (to build in Phase 1)

- **Infrastructure:**
  - `lib/api/client.js`: fetch wrapper, envelope, error codes, 401 refresh single-flight, 429 backoff, AbortController.
  - `lib/auth/AuthProvider`
  - `RequireAuth` route guard
  - `lib/money.js`: paise to ₹.
  - `lib/time.js`: UTC to the user's timezone, with tests.
  - `useQuery`-style hook: tiny and in-house. Alternatively TanStack Query; that decision is in §8.
- **Shell:**
  - `AppShell`: top nav and mobile bottom tab or drawer.
  - `Footer`, `Breadcrumbs`
  - `PageTransition`: CSS/GSAP, reduced-motion aware.
  - Lightweight `CelestialBackdrop`: CSS or an optional tiny R3F starfield, lazy-loaded. It reuses the landing tokens but never imports landing scene code paths that would change the landing.
- **UI:**
  - `Button` (primary, gold, ghost, danger, loading, disabled)
  - `Field` / `TextInput` / `Select` / `DateInput` / `TimeInput` / `Checkbox`, with inline errors mapped from `details[].path`
  - `Dialog`, `ConfirmDialog`, `Drawer`, `Toast` (aria-live)
  - `Skeleton`, `EmptyState`, `ErrorState` (retry, with requestId shown)
  - `Tabs`, `StatusBadge` (booking statuses), `Countdown` (hold expiry), `SlotPicker` (calendar and slot grid), `Stepper`, `Card`, `Monogram`, `RatingStars` (read-only and input)

The design reuses `styles/tokens.css` (ivory, champagne gold, midnight, bronze, Cormorant, Manrope, JetBrains Mono). App pages are calm and legible, with 3D only as an ambient backdrop.

## 7. Proposed implementation order (matches your phases)

1. **Phase 1, Foundation:**
   - Add `react-router-dom` and route `/` to the untouched landing, lazy-loading the app routes.
   - API client, auth (Google sign-in, callback, refresh, logout), guards, shell, the full component kit, 404, and tests for the client, refresh, money and time.
   - Wire the landing CTAs.
2. **Phase 2, Discovery:**
   - Astrologer profile (bio, languages, review summary and list, price, next available slot).
   - Home dashboard with real data, plus empty states for new users.
3. **Phase 3, Birth charts:**
   - List, create, edit, delete (with 409 handling) and detail. No fabricated calculations.
4. **Phase 4, Booking and payments:**
   - The 8 steps: chart → date → slot → consent → review → hold (countdown, resume on 409) → pay → result.
   - Load the Razorpay script on demand.
   - Duplicate-submit locks, verify-or-poll, abandon on back, and the expired-hold path.
5. **Phase 5, Consultations:**
   - Tabs, detail, consent management, reschedule, cancel (show the refund tier first), proposal accept/decline, pre-join room linking to Meet, AI summary, reports download, reviews, history timeline, notifications.
6. **Phase 6, Account and final integration:**
   - Profile edit, timezone, sessions with revoke, logout-all.
   - A full QC pass at 7 widths, a11y, reduced motion, Lighthouse, console clean, and an Impeccable critique.

After each phase: lint, tests, build, a Playwright browser pass at desktop and mobile, a console-error check, and a report of the actual results. There is no typecheck (the project is JavaScript); I will state that explicitly.

## 8. Decisions requested

1. Accept the single-astrologer adaptation (§0)?
2. Consent `textVersion` (M3): may I use a frontend constant `consent-v1` with draft copy, flagged for owner review?
3. New dependencies: `react-router-dom` (routing, required). Optional: `@tanstack/react-query` (caching and retries; otherwise I write a ~60-line hook). The Razorpay `checkout.js` is a runtime script, not an npm package.
4. Is the scope customer-only (astrologer and admin consoles deferred)?

## 9. Decisions approved (2026-12-17)

1. Single astrologer accepted (ADR 0004). Nav label "Your Astrologer". No discovery, search, ranking, comparison or filters. Booking starts with birth-chart selection.
2. Draft `consent-v1` allowed in `src/config/consent.js`, gated by `CONSENT_APPROVED=false`. Never sent as production consent until owner approval (see BACKEND-DEPENDENCIES.md).
3. `react-router-dom` + `@tanstack/react-query`, one central API client (`src/lib/api/client.js`).
4. Customer-facing pages only.
