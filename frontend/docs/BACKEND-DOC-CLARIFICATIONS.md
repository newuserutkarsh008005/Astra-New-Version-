# Backend documentation clarifications (A1–A17)

**For:** the ASTRA backend owner
**From:** the frontend integration work (see `frontend/docs/API-INTEGRATION-PLAN.md` §9)
**Date:** 2026-12-17

**This is only a request for documentation. We are not asking for any API change.** Each item asks how the existing API behaves today, so the frontend can match it exactly. A short answer, or a pointer to the right line in `docs/api/API.md` or the code, is enough. Until an item is answered, the frontend either handles every documented possibility or leaves the dependent screen unbuilt.

| ID | Question about current behaviour | Frontend work waiting on it |
|---|---|---|
| A1 | `docs/CONVENTIONS` names the bad-signature error `PAYMENT_SIGNATURE_INVALID`, while `docs/api/API.md` says `INVALID_SIGNATURE` (422). Which code does `POST /payments/verify` actually return? | None for now: the frontend accepts both. |
| A2 | `POST /payments/verify`: what are the full response shape and the possible values of `outcome`? Which fields are in the `payment` object? | Payment result screen; admin refund pre-check |
| A3 | `GET /auth/sessions`: which fields does each item have (for example id, device or user agent, createdAt, lastUsedAt, a flag for the current session)? | Sessions / devices screen |
| A4 | What are the complete enums for consultation `status` and `transcriptStatus`? | Consultation panel wording |
| A5 | Reviews: the review object's fields; how lists are paged; whether there is a rating summary; which booking statuses make a booking eligible for review, and whether it is one review per booking; the error codes; who may report a review. | Astrologer reviews, leaving a review, admin moderation |
| A6 | Is there a documented way to find the consultation for a booking, other than reading `GET /consultations`? If not, how is that list paged and filtered? | Joining a session from a booking |
| A7 | What are the shapes of `summary`, an insight item, `timeline[]` and `otherInsights[]` in `GET /consultations/:id/intelligence`? | AI summaries and history |
| A8 | What are the field names returned by `GET /availability/config`, and what body does `POST /admin/config` accept? | Booking calendar (currently assumed); admin config |
| A9 | Does the booking cancel response include the refund amount, or only a status? | Cancel confirmation wording |
| A10 | Which `textVersion` values are accepted for booking consent and for consultation consent? | Consent step |
| A11 | Who produces transcript segments (`/consultations/:id/segments`)? The web app has no capture source. Should the frontend only read them? | Transcript view |
| A12 | Notifications: the object's fields (read flag, type, link target), how the list is paged, and whether an unread count is available. | Notification centre and badge |
| A13 | Reports: the report object, the body for creating and PATCHing a draft, and the list of statuses. | Customer reports, studio report editor |
| A14 | How does an admin obtain the `paymentId` needed for `POST /admin/payments/:id/refunds`? It is not in the booking object. | Admin refunds |
| A15 | `GET /admin/analytics/overview`: the response shape, and the expected format and time zone of `from` and `to`. | Admin analytics |
| A16 | Is the `Idempotency-Key` header (marked as deferred to "Phase 6") implemented for payment endpoints today? | None for now: orders are already idempotent per booking. |
| A17 | What are the paging style (cursor?) and maximum `limit` for `GET /consultations`, `/me/notifications`, `/reviews` and the report lists? | All of these lists |
| A18 | `POST /bookings/:id/proposal/decline`: what is the resulting status and refund? The code sets `CANCELLED_BY_ASTROLOGER` with a 100% refund and returns `refundPercent`, but API.md does not say so. | Sessions: the UI uses neutral copy and refetches. |
| A19 | `GET /bookings`: can `status` take several values (for example, all upcoming statuses)? | Sessions: the UI fetches everything and splits it client-side. |
| A20 | What is the shape of `chartSnapshot` on `GET /bookings/:id`? | Session detail: only a string `label` or `fullName` is shown. |
| A21 | What does `POST /bookings/:id/reschedule` and `POST /bookings/:id/cancel` return (the booking? the refund?)? | Sessions: the UI ignores the body and refetches. |

Answers can be sent back as edits to `docs/api/API.md` or as replies to this list. The frontend will update `frontend/docs/BACKEND-DEPENDENCIES.md` as each item is answered.

## Computed chart field names (GET /customers/me/charts/:chartId/computed)
- `docs/api/API.md` lists planet fields as `body` and `signDegree`; `src/modules/customers/astro.js` returns `name` and `degreeInSign`.
- Frontend (`src/lib/positions.js`) accepts both. Backend should align the doc or the response.

## Backend answers received (2026-12-17)

| # | Answer | Frontend status |
|---|---|---|
| A12 | `GET /me/notifications` → bare array (≤100, no paging) of `{id,type,title,body,data,readAt,createdAt}`. No unread-count endpoint; unread = `readAt == null`. `POST /me/notifications/:id/read` is idempotent. | Already matches (`lib/postSession.js`, `lib/useNotifications.js`). |
| A13 | Draft `POST /consultations/:id/reports` → `PATCH /reports/:id {summary,recommendations}` → `POST /reports/:id/approve` → `POST /reports/:id/release` (renders PDF). Wrong state → 409 `REPORT_STATE`. Customers list only released. `GET /reports/:id/download` → `{url, expiresInSeconds:300}`. | Customer side matches (`ReportsList.jsx`). Astrologer editor needs Phase 9A. |
| A14 | Refund routes: `GET/POST /admin/payments/:paymentId/refunds`. **Gap:** no booking/admin view exposes `paymentId`. | **Blocked** until backend adds it (see BACKEND-DEPENDENCIES.md). |
| A15 | Analytics `from`/`to` optional ISO, offset-less = UTC, range `[from, to)`. Response `{currency, bookingsByStatus, revenue{capturedPayments,grossPaise,refundedPaise,netPaise}, refundsByStatus, reviews}`. | For Phase 9B admin. |
| A16 | No endpoint reads `Idempotency-Key`; server-side idempotency instead. | Frontend must not rely on the header. |
| A19 | `?status=` takes one booking status value. | Single-value filter only. |
| A20 | `chartSnapshot` = chart view at booking time; only on single-booking and admin views. | Noted. |
| §3 | Code is authoritative: positions use `name` / `degreeInSign` (API.md's `body`/`signDegree` is wrong). | `lib/positions.js` already normalises both. |
