# Backend dependencies (frontend view)

Documented, **not implemented**. The frontend never fakes these. Status as of Phase 1 (2026-12-17).

| ID | Need | Frontend behaviour until resolved |
|---|---|---|
| M1 | Multi-astrologer discovery | Out of scope (ADR 0004, single astrologer). |
| M2 | Chart calculation (planets, houses, wheel) | Show stored birth details only. |
| M3 / C1 | **Consent text + version approval.** `POST /bookings` and `PUT …/consent` need `textVersion`; no endpoint publishes it. | Draft `consent-v1` in `src/config/consent.js`, `CONSENT_APPROVED=false`. Booking consent step stays blocked until the owner approves wording and version, then flips the flag (or the backend publishes the text). |
| M4 | Astrologer photo, specializations, experience | Show only `displayName`, `bio`, `languages`; typographic monogram. |
| M5 | Embedded video | None. Pre-join lobby opens Google Meet. |
| M6 | Payments list / receipts | Derived from booking status. |
| M7 | Packs (D-16) | Not shown. |
| M8 | Place geocoding | Free-text place; lat/long/timezone optional and manual. |
| M9 | **CORS + OAuth redirect.** Backend `FRONTEND_ORIGIN` must equal the frontend origin, and `GOOGLE_OAUTH_REDIRECT_URI` must be `http://localhost:5173/auth/callback` (prod: `<frontend-origin>/auth/callback`). | Verified 2026-12-17: from origin `http://localhost:4173` the preflight for `/auth/google/start` is rejected (no `Access-Control-Allow-Origin`). The UI shows an honest "could not reach ASTRA" error. Run the frontend on the origin the backend allows (`npm run dev`, :5173). |
| M10 | **Resolved — checkout exists.** `POST /payments/orders` and `POST /payments/verify` are customer endpoints (earlier note was wrong). | `/book` hold view creates an order, opens Razorpay Checkout (script loaded on demand), verifies the signature, and shows "confirmed" only when the server returns `bookingStatus: CONFIRMED`; otherwise it polls `GET /bookings/:id`. `503 PAYMENTS_NOT_CONFIGURED` (no Razorpay keys locally) shows a plain message and keeps the hold. |
| D1 | **Astrologer profile not seeded.** `GET /api/v1/astrologer` returns 404 `NOT_FOUND` locally. | `/astrologer` shows "Profile not published yet"; Home's astrologer row says the same. Booking still works: it does not depend on the profile. |

## Local sign-in verified (2026-12-17)
Google sign-in works end to end against the local backend: frontend on `http://localhost:5173`, backend on `:3000`, `GOOGLE_OAUTH_REDIRECT_URI=http://localhost:5173/auth/callback`, and the same URI added to the Google OAuth client's Authorized redirect URIs. Each deployed environment needs its own `<frontend-origin>/auth/callback` registered the same way.

## A3 — `GET /auth/sessions` item shape (account settings)
`docs/api/API.md` lists the endpoint but not the item fields. The `/account` device list renders only `id`, `userAgent`, `lastUsedAt` and `current`, with fallbacks ("Unknown device", no last-active line) when absent, and accepts either a bare array or `{ items }`. Needed from backend docs: the documented item shape. No backend change requested.

## Consultation panel notes (frontend phase 6)
- **A6 — booking → consultation lookup:** no `GET /bookings/:id/consultation`. The panel matches `bookingId` in `GET /consultations` (newest 50). Older bookings beyond 50 would show "Preparing your session". Documented, not implemented.
- **A4 — enums:** `status` / `transcriptStatus` values are not in docs/api/API.md; known values get labels, unknown ones render verbatim.
- **Consent copy:** still draft (`CONSENT_APPROVED=false`), so the toggles are disabled and nothing is PUT until the owner approves the wording.

## AI summaries notes
- **A7:** API.md §8a doesn't document summary/insight shapes. Shapes were read from `src/modules/intelligence/service.js` (read only). Insights carry `category` (the doc says `type`); the UI accepts both.
- **Kundli generation:** no backend endpoint computes a chart (planets, houses, lagna) from birth details. Needs a backend chart endpoint (e.g. Swiss Ephemeris). Not implemented in the frontend.

## Reports, notifications and reviews notes (2026-12-17)
- **A12 — undocumented shapes.** `GET /me/notifications`, `POST /me/notifications/:id/read`, `GET /reviews`, `POST /bookings/:id/review`, `POST /reviews/:id/report`, `GET /consultations/:id/reports` and `GET /reports/:id/download` were wired against shapes read from backend source, not from docs/api/API.md. Please document them.
- **A13 — no "my review" read.** There is no way to know whether a booking already has a review, so the form shows on every COMPLETED session and switches to "already reviewed" only after a `409 REVIEW_EXISTS`. A `hasReview` flag on the booking would fix this.
- **A14 — no unread count / pagination.** The bell counts unread items client-side from the list, which the server caps at 100. It is polled every 2 minutes and refetched on focus.
- Reports with `hasPdf: false` are hidden from customers. A download returns `503 SERVICE_UNAVAILABLE` when report storage is not configured, and the UI says so.

## Refunds need `paymentId` (confirmed 2026-12-17, A14)
Refund routes are `GET/POST /admin/payments/:paymentId/refunds`, but no booking or admin response returns `paymentId`, so the admin UI cannot reach them. Backend change required; frontend will not invent it.

## Google Meet links need the owner Calendar connect flow (found 2026-12-17)
The maintenance run reports `meetStatus: "NOT_CONNECTED"`. `syncMeetings` needs a `googleCredential` for the `ASTROLOGER_EMAILS` user, but no backend code creates one. `docs/security/oauth-flows.md` lists "Calendar / Meet authorization" as a separate, planned flow: owner-only, calendar scopes, encrypted refresh token, plus a disconnect endpoint. Signing in with Google uses identity scopes only, so it cannot store calendar access. Until the backend ships connect, status and disconnect endpoints, the Studio shows "Meeting link being prepared" and has no Connect button. The frontend will not invent one.

**Resolved 2026-12-17:** backend feb6623 added the four endpoints. The frontend now has a Studio "Google Calendar" card and the `/studio/calendar/callback` page.

## Gemini adapter uses a retired endpoint for new keys (found 2026-12-17)
- `src/integrations/gemini/client.js` calls `v1beta/models/{model}:generateContent`.
- Google now returns 404 for new users on every model there; one response explicitly said gemini-2.5-flash "is no longer available to new users" and pointed to the Interactions API.
- Verified working with the same key: `POST https://generativelanguage.googleapis.com/v1beta/interactions` with `{"model":"gemini-3.5-flash-lite","input":"..."}` → `status: completed`.
- Effect: every AI summary job fails as PROVIDER_REJECTED (final). Needs a backend adapter update + `GEMINI_MODEL` change; then `POST /admin/consultations/:id/ai/retry`.

**Status 2026-12-17:** Fixed, with the user's approval. `src/integrations/gemini/client.js` now calls the Interactions API (`/v1beta/interactions`), and `GEMINI_MODEL=gemini-flash-lite-latest`. A live AI job finished with status SUCCEEDED. The backend team still needs to review this and add an ADR.

## Staff area: Admin and Studio (2026-12-17)
**Integrated, no backend change needed:**
- The Admin overview uses `GET /admin/analytics/overview`, `GET /admin/system/metrics`, `GET /admin/system/jobs`, `POST /admin/system/maintenance` (audited), `POST /admin/consultations/:id/ai/retry`, and the public `/health` and `/ready` probes.
- Admin bookings use list, detail, cancel and refunds. Admin users use suspend and reactivate. Admin reviews are also connected.
- Studio shows "Propose new time" and "Cancel session" (`POST /astrologer/bookings/:id/propose` and `/cancel`) on confirmed future bookings. It also has profile and availability pages.

**Missing on the backend (documented, not implemented):**
| ID | Need | Frontend until resolved |
|---|---|---|
| S1 | ~~Mailer~~ — **Resolved** (backend f5991a4, Brevo). Server-side only; no frontend change needed. Deployment must set `EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM`. | No "email sent" claims in the UI. |
| S2 | ~~Services catalogue~~ — **Resolved** (backend a755d69, ADR 0016). Integrated: Studio → Services (list/add/edit/deactivate), Book service picker (`serviceId`), service name on booking views. | Done. |
| S3 | ~~Report upload~~ — **Resolved** (backend ba08803). Integrated: Studio report attach/replace PDF before release, attachment download for astrologer and client. | Done. |
| S4 | **Reactivate a service.** `PATCH /astrologer/services/:id` accepts only the POST fields and `DELETE` deactivates; no documented way to turn an inactive service back on. Needed: accept `active: true` on PATCH (or a reactivate route). | Inactive services show an "Inactive" badge only; astrologer must add a new service. |
