# ASTRA Frontend — API Integration Development Plan

Status: **Proposed. Awaiting approval.** Nothing in this plan has been implemented by writing it.
Date: 2026-12-17
Sources: `docs/api/API.md` and `docs/api/CONVENTIONS.md` (read in full), and the current `frontend/src`.
Rule: if something is not in those two documents, this plan treats it as **unknown**. It is listed in §9 (ambiguities) and never guessed.

---

## 0. Where the frontend stands today (Phase 0 audit result)

The plan builds on working code. Nothing below gets rewritten.

| Area | What exists | Evidence |
|---|---|---|
| API client | `createApiClient`: envelope unwrap, `ApiError {status, code, message, details, requestId, retryAfter}`, bearer token, refresh on 401 then one retry, **single-flight refresh within a tab plus a Web Locks cross-tab lock** (`astra-auth-refresh`), `AbortSignal` support, `get/page/post/put/patch/del` | `src/lib/api/client.js`, `client.test.js` |
| Errors | `describeError(err, overrides)`, `fieldErrors`, `isRetryable`, `isApiError` | `src/lib/api/errors.js` |
| Tokens | Access token in memory, refresh token in localStorage `astra.refresh`, cross-tab sign-out through the `storage` event | `tokens.js`, `AuthProvider.jsx` |
| Query cache | @tanstack/react-query, central `qk` keys | `queryClient.js`, `keys.js` |
| Env | `VITE_API_ORIGIN` → `API_BASE = origin + /api/v1` | `src/config/env.js`, `.env.example` |
| Auth UI | `/sign-in`, `/auth/callback`, `RequireAuth`, `safeNext` | `pages/SignIn.jsx`, `AuthCallback.jsx`, `auth/*` |
| Customer pages | `/home`, `/astrologer`, `/charts`, `/charts/:id`, `/book` (hold → Razorpay → verify → poll) | `pages/*.jsx` |
| Domain helpers | booking (holds, window, month grid, refund lines), chart, checkout (loader, verify body, polling), time, money | `src/lib/*.js` and tests |
| UI kit | Button, EmptyState, ErrorState, FormError, Skeleton, StatusBadge, Icon | `src/ui/*` |
| Tests | vitest 68/68 passing at the last run in this session | — |

**Gaps found in the audit**
- `ChartForm.jsx` exists but has no route (create and edit chart are unreachable).
- There is no Sessions/bookings list, booking detail, cancel/reschedule/proposal UI, consultations, consent, intelligence, history, reports, notifications, reviews, profile/settings, sessions management, or any astrologer or admin screen.
- `qk` has no keys yet for intelligence, history, reports, consent, or admin.
- The confirmed-payment button points to `/home` until a Sessions page exists.

---

## 1. Scope decision needed before Phase 6 (role boundaries)

The API serves three roles: **C**, **A** and **AD**. Today the frontend is a customer app. This plan treats them as follows:

- **Customer (C):** fully in scope, Phases 1–8.
- **Astrologer (A)** (profile edit, blocks, astrologer bookings, start/end, reports authoring, customer history): proposed as an **`/studio` area gated by `roles.includes('ASTROLOGER')`**, Phase 9A.
- **Admin (AD)** (config, bookings, refunds, AI retry, reviews moderation, analytics, users): proposed as an **`/admin` area gated by `roles.includes('ADMIN')`**, Phase 9B.

Role gating in the frontend is only for UX. The backend enforces authorization. If you decide astrologer and admin tools belong in a separate app, Phases 9A and 9B drop out and nothing else changes.

---

## 2. Phase boundaries and why they changed

| # | Phase | Change from the brief | Why |
|---|---|---|---|
| 0 | Audit | Done (§0) | — |
| 1 | API infrastructure | **Mostly done.** Remaining work is hardening only. | The client already exists. The brief says not to rewrite working infrastructure. |
| 2 | Auth, profile, sessions | Adds device sessions and logout-all | They share the profile screen. |
| 3 | Charts and astrologer profile | Adds the **public reviews read** (`GET /reviews`) | The astrologer page shows reviews. Writing a review stays in Phase 8. |
| 4 | Availability, booking, scheduling | Adds the **Sessions list and booking detail**, plus cancel, reschedule and proposals | These are customer booking flows, and payment results need a place to land. |
| 5 | Razorpay | Mostly done; resume, late-webhook and hold-expiry hardening | — |
| 6 | Consultations, Meet, consent, transcripts | Transcript segment *posting* is **deferred**. See below. | No capture source exists on the frontend (§9 A11). |
| 7 | AI summaries and history | Unchanged | — |
| 8 | Reports, notifications, reviews | Analytics moves to Phase 9B | Analytics is admin-only. |
| 9 | Astrologer studio (9A) and admin (9B) | Splits "admin users" into two role areas | All A and AD endpoints are in one place, behind one scope decision. |
| 10 | End-to-end testing and stabilization | Unchanged | — |

---

## 3. Integration standards (apply to every phase)

1. **API client:** use only `api` from `src/lib/api`. Never call raw `fetch` from a page. Paths are relative to `/api/v1`.
2. **Token refresh:** keep the existing single-flight refresh with the cross-tab lock. Always replace the stored refresh token. On `INVALID_REFRESH_TOKEN` or `ACCOUNT_DISABLED`, clear the session and route to `/sign-in?next=…`.
3. **Cancellation and dedupe:** pass react-query's `signal` to `api.get`. Queries dedupe by `qk`. Mutation buttons use `busy` and `disabled` while pending so they can't be double-submitted.
4. **Errors:** switch on `code`, never on `message`. Each screen keeps a `*_ERRORS` map that `describeError` takes as overrides. Show `requestId` in ErrorState ("Reference: …"). `VALIDATION_ERROR` details map to fields through `fieldErrors`. On 429, disable the action for `retryAfter` seconds. Retry 503 `CONCURRENT_UPDATE` once automatically; on 409 `CONCURRENT_UPDATE`, refetch, then let the user retry.
5. **Response typing:** no TypeScript (per the stack). Each domain gets a small `lib/<domain>.js` holding JSDoc typedefs and pure helpers with unit tests. Undocumented fields are read defensively (`?.`) and never relied on for control flow.
6. **Caching and invalidation:** add a `qk` key per resource. Every mutation `onSuccess` invalidates exactly the keys listed per phase below. Lists use `useInfiniteQuery` and `meta.nextCursor`.
7. **Forms:** client-side validation copies the documented limits exactly (lengths, formats, enums). The server's 422 stays the source of truth. Bodies are strict, so **send only documented fields** and strip empty optionals.
8. **Optimistic updates:** allowed only for idempotent, low-risk toggles: marking a notification read, and the consent toggle *before* lock (rolled back on error). **Never optimistic** for bookings, payments, cancels, reschedules, refunds, suspensions or report release.
9. **Route protection:** `RequireAuth` plus a new `RequireRole(role)`. Hide nav items for roles the user doesn't have. A backend 403 or 404 renders an access message, not a crash.
10. **Payment state:** show success only when the server reports `bookingStatus === 'CONFIRMED'`. Otherwise poll `GET /bookings/:id`. Never infer success from the Razorpay callback alone.
11. **Environment:** use only `VITE_API_ORIGIN`. No secrets in the frontend. The Razorpay `keyId` comes from the order response.
12. **Logging:** no third-party logging. In dev, use `console.warn` with `code` and `requestId`. Never log tokens, the binding, signatures or transcript text.
13. **Times and money:** display in the user's `timezone` (from `/users/me`), falling back to the config timezone. Send `startsAt` exactly as received. Money uses `formatPaise` with the currency field.
14. **No new libraries** unless a phase states why one is needed. None are planned.

---

## 4. Phase plan

Each phase lists: (1) objective · (2) endpoints · (3) pages and components · (4) services and hooks · (5) data flow · (6) state · (7) UI states · (8) auth · (9) dependencies · (10) ordered tasks · (11) acceptance criteria · (12) tests · (13) definition of done.

**Shared definition of done (every phase):** eslint is clean; vitest passes; `vite build` passes; Playwright runs at 375/390/430/768/1024/1280/1440 with no console errors; reduced motion is honoured; keyboard and labels are accessible; no dead buttons; nothing is faked; any new backend gap is recorded in `BACKEND-DEPENDENCIES.md`; every result reported was actually run.

### Phase 1 — API infrastructure hardening
1. **Objective:** close the small gaps in the existing client without rewriting it.
2. **Endpoints:** none new. Optionally `GET /health` for a dev banner.
3. **Pages/components:** `ErrorState` shows `requestId`; a rate-limit notice.
4. **Services/hooks:** extend `qk` (consent, intelligence, history, reports, notifications page, admin keys); `useCursorList(key, path, query)` wrapping `useInfiniteQuery` + `api.page`; `RequireRole`.
5. **Data flow:** page → hook → `api` → envelope → cache.
6. **State:** server state lives only in react-query. Auth state lives in AuthProvider. No global store.
7. **UI states:** use the standard Skeleton, EmptyState, ErrorState (with retry and reference), and FormError components.
8. **Auth:** add a test confirming the refresh lock still holds.
9. **Dependencies:** none.
10. **Tasks:** (a) qk additions; (b) `useCursorList`; (c) `RequireRole` with tests; (d) requestId in ErrorState; (e) Retry-After handling helper; (f) one auto-retry for 503 `CONCURRENT_UPDATE` in mutation helpers.
11. **Acceptance:** cursor lists stop exactly at `nextCursor: null`; a 429 disables the action for `Retry-After`; role routes redirect correctly.
12. **Tests:** unit tests for `useCursorList` paging, `RequireRole`, the retry policy, and the Retry-After countdown.
13. **DoD:** shared DoD.

### Phase 2 — Auth, profile and device sessions
1. **Objective:** finish the account surface.
2. **Endpoints:** `/auth/google/start`, `/auth/google/callback`, `/auth/refresh`, `/auth/logout`, `/auth/logout-all`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `GET`/`PATCH /users/me`. The first three are already wired.
3. **Pages:** `/account` (displayName, phone, timezone), and a "Signed-in devices" section with revoke and "Sign out everywhere".
4. **Hooks:** `useMe`, `useUpdateMe`, `useSessions`, `useRevokeSession`, `useLogoutAll`.
5. **Data flow:** PATCH → `setQueryData(qk.me)` + AuthProvider user refresh. Revoke → invalidate `qk.sessions`. Logout-all → clear the session locally → `/sign-in`.
6. **State:** a form with a dirty check. Send only changed fields (at least one is required).
7. **UI states:** loading skeleton; the sessions list empty state is "only this device"; field errors from 422; success toast "Saved".
8. **Auth:** Any role. If the revoked session is the current one, treat it like logout.
9. **Dependencies:** **the sessions list item shape is undocumented** (A3). We cannot mark "this device" without a documented field.
10. **Tasks:** (a) `lib/profile.js` validators (E.164 regex, IANA check via `Intl.supportedValuesOf('timeZone')` with a fallback); (b) Account page; (c) sessions section, built only after A3 is resolved, or rendering documented fields only; (d) a nav entry; (e) the full sign-in error matrix (`OAUTH_STATE_INVALID` → restart, `EMAIL_IN_USE`, `ACCOUNT_DISABLED`, `AUTH_NOT_CONFIGURED`, `GOOGLE_UNAVAILABLE`). Partly done in `authErrors.js`; verify.
11. **Acceptance:** edits persist and reload correctly; an invalid phone or timezone is blocked on the client and the server's 422 is shown; logout-all signs out other tabs.
12. **Tests:** validators; a PATCH body that has no unknown fields; the logout-all flow with a mocked API.
13. **DoD:** shared DoD.

### Phase 3 — Charts, astrologer profile, public reviews
1. **Objective:** full chart CRUD and the public astrologer page.
2. **Endpoints:** `/customers/me/charts` with GET/POST, and `/:chartId` with GET/PATCH/DELETE; `GET /astrologer`; `GET /reviews`.
3. **Pages:** route `ChartForm` at `/charts/new` and `/charts/:id/edit`; delete on ChartDetail; a reviews section on `/astrologer`.
4. **Hooks:** `useCharts`, `useChart`, `useSaveChart`, `useDeleteChart`, `useAstrologer`, `useReviews`.
5. **Data flow:** save → invalidate `qk.charts` + set `qk.chart(id)`. Delete → remove from the cache → navigate to `/charts`.
6. **State:** form state; `birthTimeUnknown` forces `timeOfBirth: null`; lat/lng/placeTimezone are null unless known.
7. **UI states:** DELETE `CHART_IN_USE` → "This chart is used by an upcoming session". `/astrologer` 404 → the existing honest "profile not published yet" state. Reviews empty → "No reviews yet".
8. **Auth:** charts require C. Astrologer and reviews are public.
9. **Dependencies:** **the `GET /reviews` item shape and paging are undocumented** (A5). The D1 profile seed is still a backend data gap.
10. **Tasks:** (a) routes for ChartForm; (b) field limits in `lib/chart.js`; (c) a delete confirm dialog; (d) reviews list, built only after A5 is resolved.
11. **Acceptance:** create, edit and delete round-trip; DOB before 1900 is blocked; the 409 is handled.
12. **Tests:** chart validators; a body without unknown fields; delete error mapping.
13. **DoD:** shared DoD.

### Phase 4 — Availability, booking, sessions, reschedule, proposals
1. **Objective:** the complete customer booking lifecycle apart from payment.
2. **Endpoints:** `GET /availability/config`, `GET /availability/slots`, `POST /bookings`, `GET /bookings` (`?limit&cursor&status`), `GET /bookings/:id`, `/abandon`, `/cancel`, `/reschedule`, `/proposal/accept`, `/proposal/decline`.
3. **Pages:** `/book` (exists); **`/sessions`** (upcoming and past tabs via the status filter); **`/sessions/:bookingId`** (detail with chartSnapshot, refund preview, actions); a reschedule picker that reuses the calendar.
4. **Hooks:** `useBookings(status)`, `useBooking(id)`, `useCancelBooking`, `useReschedule`, `useAcceptProposal`, `useDeclineProposal`.
5. **Data flow:** each mutation → invalidate `qk.bookings`, `qk.booking(id)` and the slot ranges (`['availability','slots']`). Reschedule and accept also invalidate `qk.consultations`.
6. **State:** action availability is derived purely from booking fields: status `CONFIRMED`; `rescheduleCount < 1`; `startsAt - now ≥ rescheduleMinHours`; `proposal` null or open. These live in `lib/booking.js` and are unit-tested. The server still decides.
7. **UI states:** the full error map: `SLOT_UNAVAILABLE` (refresh the slots), `ACTIVE_HOLD_EXISTS` (offer to resume `details.bookingId`), `NOT_RESCHEDULABLE`, `PROPOSAL_PENDING`, `RESCHEDULE_LIMIT_REACHED`, `SAME_SLOT`, `NO_OPEN_PROPOSAL`, `CONCURRENT_UPDATE`, `INVALID_STATUS_TRANSITION`, `OUTSIDE_BOOKING_WINDOW`, `RESCHEDULE_TOO_LATE`, `CONFIG_MISSING`. Cancel shows the refund tier preview, labelled "estimate per policy".
8. **Auth:** C.
9. **Dependencies:** the config object fields are not documented (A8). The frontend already assumes field names for them, so that assumption needs confirming. Exact refund amounts aren't returned by cancel (A9), so the preview stays labelled as an estimate.
10. **Tasks:** (a) action-eligibility helpers with tests; (b) Sessions list (infinite); (c) booking detail; (d) cancel dialog with an optional reason; (e) reschedule flow; (f) proposal banner with accept and decline, showing `proposal.expiresAt`; (g) switch the post-payment button to `/sessions/:id`; (h) Home "next session" links to the detail page.
11. **Acceptance:** every documented 409/422 has customer-readable copy; no action is offered that the eligibility helpers say is invalid; lists page correctly.
12. **Tests:** eligibility helpers (boundary at exactly `rescheduleMinHours`); error maps; Playwright on a mocked confirmed booking with a proposal.
13. **DoD:** shared DoD.

### Phase 5 — Razorpay hardening
1. **Objective:** make the existing checkout robust.
2. **Endpoints:** `POST /payments/orders`, `POST /payments/verify`, `GET /bookings/:id` (polling).
3. **Pages:** the HoldView in `/book` (exists); a "Complete payment" entry from the Sessions list and detail for a live `PENDING_PAYMENT` hold.
4. **Hooks/services:** `lib/checkout.js` (exists).
5. **Data flow:** order (idempotent per booking) → Checkout → verify → if not CONFIRMED, poll → invalidate bookings and consultations.
6. **State:** `payState` machine: idle → opening → verifying → confirmed | unconfirmed | failed.
7. **UI states:** `BOOKING_NOT_PAYABLE`, `PAYMENT_NOT_CAPTURED`, `INVALID_SIGNATURE` (also map `PAYMENT_SIGNATURE_INVALID`, A1), `PAYMENTS_NOT_CONFIGURED`. A late webhook after the hold expired → refetch before showing "hold ended".
8. **Auth:** C.
9. **Dependencies:** sandbox Razorpay keys on the backend to test the real path (environment, not code). The shapes of the verify `outcome` and `payment` fields are undocumented (A2), so the UI keys only on `bookingStatus`.
10. **Tasks:** (a) resume a hold from `ACTIVE_HOLD_EXISTS` and from Sessions; (b) on hold-countdown expiry, refetch the booking before showing "hold ended"; (c) map both signature codes; (d) a sandbox end-to-end run.
11. **Acceptance:** a sandbox payment confirms; a closed tab plus the webhook shows confirmed on return; a double click creates one order.
12. **Tests:** existing checkout tests plus the late-confirm path and code mapping.
13. **DoD:** shared DoD plus one real sandbox payment, recorded.

### Phase 6 — Consultations, Meet, consent
1. **Objective:** before and during the session.
2. **Endpoints:** `GET /consultations`, `GET /consultations/:id`, `GET` and `PUT /consultations/:id/consent`. Segments are deferred (see Phase 2 of §2 and A11).
3. **Pages:** on `/sessions/:bookingId`, a consultation panel: Meet join button (when `meetReady` and `meetJoinUrl`), otherwise "Meeting link being prepared"; consent toggles for TRANSCRIPTION and AI_PROCESSING with the exact text and version; a status line.
4. **Hooks:** `useConsultations`, `useConsultation(id)`, `useConsent(id)`, `useSetConsent`.
5. **Data flow:** booking → consultation found by `bookingId` in the list. The link between booking and consultation is only known through the list, A6. Poll every 60 s while the start is under 30 min away and `meetReady` is false.
6. **State:** consent is the server's `effective` flag. The toggle is locked when `now ≥ startsAt` or the server returns `CONSENT_LOCKED`.
7. **UI states:** the consultation isn't created yet after confirmation → "Preparing your session (can take a few minutes)". Errors: `CONSENT_LOCKED`, `BOOKING_NOT_ACTIVE`, `CONSULTATION_STATE`.
8. **Auth:** party only. A 404 means not a party.
9. **Dependencies:** **the consultation `status` and `transcriptStatus` enums are undocumented** (A4), so they are shown as neutral text only. **Consent copy approval:** `CONSENT_APPROVED=false` in `config/consent.js` blocks submission until legal text is approved (a product dependency). The consent `textVersion` must match what the server accepts (A10).
10. **Tasks:** (a) `lib/consultation.js` (join-window helper, consent lock helper); (b) the panel; (c) consent UI; (d) polling; (e) a Join link that opens `meetJoinUrl` with `rel=noopener` and is never logged.
11. **Acceptance:** the join button appears only with a URL; consent can't be changed after the start; withdrawal is reflected on reload.
12. **Tests:** lock helper boundary at `startsAt`; consent body shape; panel states with a mocked API.
13. **DoD:** shared DoD.

### Phase 7 — AI summaries and consultation history
1. **Objective:** after-session insight.
2. **Endpoints:** `GET /consultations/:id/intelligence`, `DELETE /consultations/:id/summary`, `GET /me/consultation-history`.
3. **Pages:** a summary panel on session detail; `/journey`, a history timeline with "other insights".
4. **Hooks:** `useIntelligence(id)` (polls while `processing.status` is QUEUED, RUNNING or WAITING_QUOTA), `useHideSummary`, `useHistory`.
5. **Data flow:** hide → invalidate intelligence and history.
6. **State:** a processing-status → copy map for all six documented values.
7. **UI states:** SKIPPED_NO_CONSENT → "No summary: AI processing wasn't allowed". FAILED → "Summary unavailable". WAITING_QUOTA → "Queued — this can take a while". Insights grouped by KEY_POINT, RECOMMENDATION and FOLLOW_UP.
8. **Auth:** C for history and hide. A 404 means not a party.
9. **Dependencies:** **the shapes of `summary`, insight items, `timeline[]` items and `otherInsights[]` are undocumented** (A7). Rendering those parts waits for documentation.
10. **Tasks:** (a) status map; (b) summary panel; (c) hide with a confirm (irreversible for the customer view); (d) timeline after A7.
11. **Acceptance:** polling stops at a terminal status; hide removes the summary everywhere.
12. **Tests:** status map; polling stop condition; hide invalidation.
13. **DoD:** shared DoD.

### Phase 8 — Reports, notifications, reviews (customer side)
1. **Objective:** close the post-session loop.
2. **Endpoints:** `GET /consultations/:id/reports`, `GET /reports/:id/download`, `GET /me/notifications`, `POST /me/notifications/:id/read`, `POST /bookings/:id/review`, `POST /reviews/:id/report`.
3. **Pages:** a reports list on session detail with download; a notifications bell and panel in the shell; a review form on a completed session; "Report review" on the astrologer reviews list.
4. **Hooks:** `useReports(cid)`, `useDownloadReport` (fetch the URL on click and open it immediately; never cache it, since it expires in 300 s), `useNotifications`, `useMarkRead` (optimistic), `useSubmitReview`, `useReportReview`.
5. **Data flow:** review → invalidate the reviews list and booking. Read → update the notifications cache.
6. **State:** an unread count derived from the list, if a read flag exists (A12).
7. **UI states:** empty lists; download error; review rating 1–5 required, comment optional.
8. **Auth:** C. Reviews read is public.
9. **Dependencies:** **report, notification and review object shapes, review eligibility rules (which statuses, one per booking) and their error codes are undocumented** (A5, A12, A13). Notifications have no documented polling cadence or unread count.
10. **Tasks:** after the shapes are documented: (a) reports; (b) notifications; (c) review form (offered only for `COMPLETED`, per a rule to confirm); (d) report review.
11. **Acceptance:** download opens a fresh URL every time; mark-read survives a reload.
12. **Tests:** review validation; optimistic read rollback.
13. **DoD:** shared DoD.

### Phase 9A — Astrologer studio (if in scope, §1)
- **Endpoints:**
  - `GET`/`PUT /astrologer/profile`
  - `GET`/`POST`/`DELETE /availability/blocks`
  - `GET /astrologer/bookings[/:id]`, `/cancel`, `/propose`
  - `POST /consultations/:id/start` and `/end`
  - reports: `POST /consultations/:id/reports`, `PATCH /reports/:id`, `/approve`, `/release`
  - `GET /customers/:id/consultation-history`
  - `GET /consultations/:id/intelligence`
- **Pages:** `/studio` (today's sessions with start and end inside the documented window), schedule and blocks, bookings and propose, profile edit, report editor, client history.
- **Key errors:** `SLOT_HAS_BOOKINGS`, `OUTSIDE_SESSION_WINDOW`, `CONSULTATION_STATE`, `PROPOSAL_PENDING`, `RESCHEDULE_TOO_LATE`, 503 on release without storage.
- **Dependencies:** the report object and draft body are undocumented (A13), so the report editor is blocked until they are.
- **Tests:** start-window helper (10 min before to endsAt), languages 1–10 unique validator.

### Phase 9B — Admin console (if in scope, §1)
- **Endpoints:**
  - `/admin/users` (list, suspend, reactivate)
  - `/admin/bookings[/:id]`, `/cancel` (reason required)
  - `GET`/`POST /admin/payments/:paymentId/refunds`
  - `POST /admin/config`
  - `POST /admin/consultations/:id/ai/retry`
  - `GET /admin/reviews/reported`, `/hide`, `/unhide`
  - `GET /admin/analytics/overview`
  - `GET /consultations` (all)
  - `GET /customers/:id/consultation-history` (audited)
- **Rules:** every destructive action needs a confirm dialog and a typed reason. A refund amount can't exceed what was captured; the client pre-checks only if the captured amount is available (A2), and the server enforces `REFUND_EXCEEDS_CAPTURED` either way. Show the audit notice "This view is audited" on history views. `meetJoinUrl` is always null for admins, so show no join button.
- **Dependencies:** the analytics overview shape, the refund list item, the reported-review item, the user list item, the admin config body (A8), and where admins get a `paymentId` (it is not in the documented booking object, A14). The refund UI is blocked until A14 is resolved.
- **Tests:** reason validators (refund 3–500); `CANNOT_MODERATE_SELF` and `PROTECTED_ACCOUNT` copy.

### Phase 10 — End-to-end testing and stabilization
- **Playwright journeys against the real local backend** (not mocks), following the API.md "End-to-end customer journey": sign-in (can be stubbed with a test token only if the backend provides a documented test path; otherwise run it manually), chart, slot, hold, sandbox payment, consultation appears, consent, after-session summary.
- **Matrix:** 7 viewports; reduced motion; keyboard-only; a throttled network; 401 → refresh mid-flow; two tabs refreshing at once; rate-limit behaviour.
- **Exit:** zero console errors; Lighthouse accessibility ≥ 95 on the app pages; the BACKEND-DEPENDENCIES list reconciled.

---

## 5. API-to-screen mapping

| Screen (route) | Endpoints |
|---|---|
| `/sign-in`, `/auth/callback` | auth/google/start, auth/google/callback |
| shell (all) | auth/refresh, users/me, me/notifications, notifications/:id/read |
| `/home` | users/me, bookings (next), consultations |
| `/account` | users/me (GET, PATCH), auth/sessions, sessions/:id DELETE, logout, logout-all |
| `/astrologer` | astrologer, reviews, reviews/:id/report |
| `/charts`, `/charts/:id`, `/charts/new`, `/charts/:id/edit` | customers/me/charts (all verbs) |
| `/book` | availability/config, availability/slots, charts, bookings POST, abandon, payments/orders, payments/verify, bookings/:id |
| `/sessions` | bookings (cursor, status) |
| `/sessions/:bookingId` | bookings/:id, cancel, reschedule, proposal/accept, proposal/decline, payments/*, consultations, consultations/:id, consent GET/PUT, intelligence, summary DELETE, consultations/:id/reports, reports/:id/download, bookings/:id/review |
| `/journey` | me/consultation-history |
| `/studio/*` (A) | astrologer/profile, availability/blocks, astrologer/bookings*, consultations start/end, reports authoring, customers/:id/consultation-history |
| `/admin/*` (AD) | admin/users*, admin/bookings*, admin/payments refunds, admin/config, admin/consultations ai/retry, admin/reviews*, admin/analytics/overview |

---

## 6. Endpoint coverage matrix

Status: ✅ integrated · 🟡 partial · ⬜ planned · ⛔ blocked on documentation · — not called by the frontend

| Endpoint | Role | Phase | Status |
|---|---|---|---|
| POST /auth/google/start | Public | 2 | ✅ |
| POST /auth/google/callback | Public | 2 | ✅ |
| POST /auth/refresh | Public | 1 | ✅ (single-flight plus cross-tab lock) |
| POST /auth/logout | Any | 2 | 🟡 verify UI wiring |
| POST /auth/logout-all | Any | 2 | ⬜ |
| GET /auth/sessions | Any | 2 | ⛔ A3 |
| DELETE /auth/sessions/:id | Any | 2 | ⛔ A3 |
| GET /users/me | Any | 2 | ✅ |
| PATCH /users/me | Any | 2 | ⬜ |
| GET /customers/me/charts | C | 3 | ✅ |
| POST /customers/me/charts | C | 3 | 🟡 form exists, unrouted |
| GET /customers/me/charts/:id | C | 3 | ✅ |
| PATCH /customers/me/charts/:id | C | 3 | ⬜ |
| DELETE /customers/me/charts/:id | C | 3 | ⬜ |
| GET /astrologer | Public | 3 | ✅ (404 locally, D1) |
| GET/PUT /astrologer/profile | A | 9A | ⬜ |
| GET /availability/slots | Public | 4 | ✅ |
| GET /availability/config | Public | 4 | ✅ (field names assumed, A8) |
| POST /admin/config | AD | 9B | ⛔ A8 |
| GET/POST/DELETE /availability/blocks | A, AD | 9A | ⬜ |
| POST /bookings | C | 4 | ✅ |
| GET /bookings | C | 4 | 🟡 Home uses it; no list page |
| GET /bookings/:id | C | 4 | ✅ |
| POST /bookings/:id/abandon | C | 4 | ✅ |
| POST /bookings/:id/cancel | C | 4 | ⬜ |
| POST /bookings/:id/reschedule | C | 4 | ⬜ |
| POST /bookings/:id/proposal/accept, /decline | C | 4 | ⬜ |
| GET /astrologer/bookings[/:id], cancel, propose | A | 9A | ⬜ |
| GET /admin/bookings[/:id], cancel | AD | 9B | ⬜ |
| POST /payments/orders | C | 5 | ✅ |
| POST /payments/verify | C | 5 | ✅ (sandbox path not yet run) |
| GET/POST /admin/payments/:id/refunds | AD | 9B | ⛔ A14 |
| POST /payments/webhooks/razorpay | server | — | — never |
| GET /consultations | Any | 6 | ⬜ |
| GET /consultations/:id | party, AD | 6 | ⬜ |
| POST /consultations/:id/start, /end | A | 9A | ⬜ |
| GET/PUT /consultations/:id/consent | party / C | 6 | ⬜ (PUT gated by CONSENT_APPROVED) |
| POST /consultations/:id/segments | party | deferred | ⛔ A11 |
| GET /consultations/:id/intelligence | C, A, AD | 7 | 🟡 status only; ⛔ A7 for content |
| DELETE /consultations/:id/summary | C | 7 | ⬜ |
| GET /me/consultation-history | C | 7 | ⛔ A7 |
| GET /customers/:id/consultation-history | A, AD | 9 | ⛔ A7 |
| POST /admin/consultations/:id/ai/retry | AD | 9B | ⬜ |
| POST /consultations/:id/reports, PATCH/approve/release /reports/:id | A | 9A | ⛔ A13 |
| GET /consultations/:id/reports | party | 8 | ⛔ A13 |
| GET /reports/:id/download | party | 8 | ⬜ (shape documented) |
| GET /me/notifications, POST …/read | Any | 8 | ⛔ A12 |
| GET /reviews | Public | 3 | ⛔ A5 |
| POST /bookings/:id/review | C | 8 | ⬜ (eligibility A5) |
| POST /reviews/:id/report | Any? | 8 | ⬜ (role not stated, A5) |
| GET /admin/reviews/reported, hide, unhide | AD | 9B | ⛔ A5 |
| GET /admin/analytics/overview | AD | 9B | ⛔ A15 |
| GET /admin/users, suspend, reactivate | AD | 9B | ⛔ user list item shape |
| GET /health, /ready | Public | 1 | — optional dev banner |

---

## 7. Dependency map

```
Phase 1 infra ──► every later phase
Phase 2 auth/profile ──► timezone used by 4, 6, 7
Phase 3 charts ──► Phase 4 booking (chartId required)
Phase 4 booking + Sessions ──► Phase 5 (pay from Sessions) ──► Phase 6 (consultation exists only after CONFIRMED)
Phase 6 consent ──► Phase 7 (AI only with AI_PROCESSING consent)
Phase 6/7 session detail ──► Phase 8 (reports, review on the same screen)
Scope decision §1 ──► Phase 9A / 9B
All ──► Phase 10
External: Razorpay sandbox keys (5), legal consent copy (6), storage configured (8 reports), astrologer profile seed (3, D1)
Docs: A1–A15 (§9) gate the ⛔ rows above
```

---

## 8. Risk register

| # | Risk | Likelihood / Impact | Mitigation |
|---|---|---|---|
| R1 | Two tabs refresh at once, the reused token revokes the session | Medium / High | Already mitigated by single-flight plus Web Locks. Keep a test. Browsers without Web Locks fall back to per-tab only, so document this. |
| R2 | The hold expires while the Razorpay modal is open | Medium / High | Show the countdown; on `BOOKING_NOT_PAYABLE`, refetch; the server is the source of truth. |
| R3 | The webhook confirms after the UI shows failure or expiry | Medium / Medium | Poll after verify; refetch before showing "hold ended"; Sessions shows the real status. |
| R4 | Double-submitting holds, orders or cancels | Medium / High | Busy and disabled buttons; orders are idempotent per booking; `ACTIVE_HOLD_EXISTS` → resume. |
| R5 | A slot is taken between viewing and holding | High / Low | Handle `SLOT_UNAVAILABLE` → refetch the slots and keep the user's date. |
| R6 | Concurrent booking edits (customer reschedule vs astrologer proposal) | Low / Medium | Handle `PROPOSAL_PENDING` and `CONCURRENT_UPDATE` → reload. Never optimistic. |
| R7 | Undocumented shapes break rendering | High / Medium | ⛔ until documented; defensive reads; never control flow on unknown fields. |
| R8 | The signature error code mismatch (A1) | Medium / Low | Map both codes. |
| R9 | Consent legal text not approved | High / High for Phase 6 | `CONSENT_APPROVED` gate already exists; the UI stays read-only until approved. |
| R10 | Meet URL or report URL leaks through logs or caching | Low / High | Never log them; don't persist the download URL; `rel=noopener`. |
| R11 | Admin actions misused | Low / High | Confirm dialogs, typed reasons, server audit; no optimistic updates. |
| R12 | Rate limits on auth (callback 10/min) during testing | Medium / Low | Honour Retry-After; space out test runs. |
| R13 | Timezone display errors around DST or the customer's zone | Medium / Medium | Format from ISO UTC with Intl only; unit-test with fixed zones. |
| R14 | Strict bodies reject extra fields | Medium / Low | Pure body builders with tests per mutation. |
| R15 | Consultation appears only after a maintenance run | High / Low | "Preparing" state plus polling. |

---

## 9. Ambiguities and missing contracts (for backend docs — **not** to be implemented by the frontend)

| ID | Item | Blocks |
|---|---|---|
| A1 | CONVENTIONS says `PAYMENT_SIGNATURE_INVALID`; API.md says `INVALID_SIGNATURE` (422). Which is live? | — (map both) |
| A2 | `POST /payments/verify` → shape and enum of `outcome` and `payment` | Phase 5 detail, 9B refund pre-check |
| A3 | `GET /auth/sessions` item shape (id, device, createdAt, current?) | Phase 2 sessions |
| A4 | Consultation `status` and `transcriptStatus` enums | Phase 6 copy |
| A5 | Review object, list paging and summary; eligibility (booking statuses, once per booking); errors; who may report | Phases 3, 8, 9B |
| A6 | No booking → consultation lookup other than scanning `GET /consultations` (paging not stated) | Phase 6 efficiency |
| A7 | `summary`, insight item, `timeline[]`, `otherInsights[]` shapes | Phase 7 |
| A8 | `GET /availability/config` field names and the `POST /admin/config` body are not listed | Phase 4 (assumed today), 9B |
| A9 | Cancel response: is the refund amount returned? | Phase 4 cancel copy |
| A10 | Accepted consent `textVersion` values for bookings and consultations | Phase 6 |
| A11 | Who produces transcript segments (no capture source in the web app) | segments posting |
| A12 | Notification object (read flag, type, link), paging, unread count | Phase 8 |
| A13 | Report object, draft create/PATCH body, statuses | Phases 8, 9A |
| A14 | How admins obtain a `paymentId` (not in the booking object) | 9B refunds |
| A15 | Analytics overview shape and the `from/to` format | 9B |
| A16 | `Idempotency-Key`: deferred to "Phase 6"; is it implemented for payments? | — (orders are idempotent per booking anyway) |
| A17 | Paging and limits for `GET /consultations`, `/me/notifications`, `/reviews`, report lists | lists |

---

## 10. Recommended sequence

1. **Phase 1** hardening (small) → 2. **Phase 4** Sessions list and detail (unblocks the post-payment landing; highest user value) → 3. **Phase 3** chart routes and delete → 4. **Phase 5** hardening and a sandbox run → 5. **Phase 2** account (sessions part after A3) → 6. **Phase 6** consultation panel (consent writes after legal approval) → 7. **Phase 7** status UI now, content after A7 → 8. **Phase 8** after A5, A12 and A13 → 9. **Phase 9A/9B** after the scope decision → 10. **Phase 10**.

Phase 4 comes before 2 and 3 because the payment flow has nowhere to land, and booking management is what customers need most after paying. Every phase still meets its own DoD before the next one starts.

## 11. Approval needed
1. The role scope (§1): are the astrologer studio and admin console in this frontend?
2. The sequence (§10).
3. Sending A1–A17 to the backend owner (documentation only, no contract changes).
