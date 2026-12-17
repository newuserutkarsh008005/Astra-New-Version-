# ASTRA API — frontend reference

Status: **Implemented** through Phase 9 (auth, users, charts, astrologer profile, admin, availability, bookings, payments, consultations, AI intelligence, reports, notifications, reviews, analytics).

General rules (envelope, error shape, pagination, request ids, rate limits) are in [CONVENTIONS.md](CONVENTIONS.md). This file lists each endpoint and the flows the frontend needs.

## Basics

- **Base URL:** `{API_ORIGIN}/api/v1`. Health checks sit at the root: `GET /health`, `GET /ready`.
- **Auth header:** `Authorization: Bearer <accessToken>` on every endpoint marked with a role.
- **CORS:** only `FRONTEND_ORIGIN` is allowed.
- **Success body:** `{ "data": …, "meta"?: { "nextCursor": "…" | null } }`
- **Error body:** `{ "error": { "code", "message", "details"?, "requestId" } }`. Switch on `code`, never on `message`.
- **Strict bodies:** an unknown field is rejected with 422 `VALIDATION_ERROR`, and `details` lists `{ path, message }`.
- **Money:** integer paise plus `currency` (`"INR"`). Divide by 100 only for display.
- **Times:** ISO 8601 UTC strings. Send `startsAt` exactly as it came back from `/availability/slots`.
- **Pagination:** `?limit=1..100&cursor=<nextCursor>`. Stop when `nextCursor` is `null`.
- **429 `RATE_LIMITED`:** wait for the number of seconds in `Retry-After`.

Role legend: **Public** = no token · **Any** = any signed-in user · **C** = CUSTOMER · **A** = ASTROLOGER · **AD** = ADMIN.

---

## 1. Authentication (Google sign-in)

### Flow

1. `POST /auth/google/start` with `{ redirectPath? }`. The response is `{ authorizationUrl, binding }`.
   - Store `binding` in `sessionStorage`.
   - Send the browser to `authorizationUrl`.
2. Google redirects back to the frontend callback page with `?code=…&state=…`.
3. `POST /auth/google/callback` with `{ code, state, binding }`. The response is a token bundle (below).
4. Keep `accessToken` in memory. Keep `refreshToken` in secure storage.
5. When a call returns 401 `UNAUTHORIZED`, call `POST /auth/refresh` once, then retry the original call.
   - Every refresh returns a **new** refresh token. Always replace the stored one.
   - If an old refresh token is reused, the whole session is revoked and the user must sign in again.
   - If two tabs refresh at the same moment, one of them can be logged out. Make sure only one refresh call is in flight at a time.

**Token bundle** (from callback and refresh):
```json
{ "accessToken": "…", "accessTokenExpiresAt": "ISO", "refreshToken": "…", "refreshTokenExpiresAt": "ISO",
  "user": { "id", "email", "displayName", "roles": ["CUSTOMER"], … } }
```

| Method | Path | Role | Body | Response |
|---|---|---|---|---|
| POST | `/auth/google/start` | Public | `{ redirectPath?: "/path" }` | `{ authorizationUrl, binding }` |
| POST | `/auth/google/callback` | Public | `{ code, state, binding }` | token bundle |
| POST | `/auth/refresh` | Public | `{ refreshToken }` | token bundle |
| POST | `/auth/logout` | Any | — | 204 |
| POST | `/auth/logout-all` | Any | — | 204 (signs out every device) |
| GET | `/auth/sessions` | Any | — | list of active sessions |
| DELETE | `/auth/sessions/:id` | Any | — | 204 |

**Errors:**
- 400: `OAUTH_STATE_INVALID` (restart sign-in), `LOGIN_FAILED`
- 401: `INVALID_REFRESH_TOKEN` (send the user to login)
- 403: `ACCOUNT_DISABLED`
- 409: `EMAIL_IN_USE`
- 503: `AUTH_NOT_CONFIGURED`, `GOOGLE_UNAVAILABLE`

### Google Calendar connect (owner-astrologer only)

A separate flow from sign-in (`docs/security/oauth-flows.md` §Calendar). It needs a signed-in session (`Authorization: Bearer`). Only the owner-astrologer (the single `ASTROLOGER_EMAILS` entry) may call these endpoints. Admins, customers and anyone else get 403 `FORBIDDEN`, so hide the "Connect Google Calendar" card for them.

1. `POST /auth/google/calendar/start` with `{ redirectPath? }`. The response is `{ authorizationUrl, binding }`. Store `binding` in `sessionStorage` (same as login) and send the browser to `authorizationUrl`.
2. Google redirects to `GOOGLE_CALENDAR_REDIRECT_URI`, the frontend page `/studio/calendar/callback`, with `?code=…&state=…`.
3. `POST /auth/google/calendar/callback` with `{ code, state, binding }`. The response is `{ connected: true, scopes, connectedAt, redirectPath }`. `redirectPath` is the value sent to start, or `null`.

| Method | Path | Role | Body | Response |
|---|---|---|---|---|
| POST | `/auth/google/calendar/start` | Owner | `{ redirectPath?: "/path" }` | `{ authorizationUrl, binding }` |
| POST | `/auth/google/calendar/callback` | Owner | `{ code, state, binding }` | `{ connected: true, scopes, connectedAt, redirectPath }` |
| GET | `/auth/google/calendar` | Owner | — | `{ connected, scopes, connectedAt }` (`scopes`/`connectedAt` are `null` when not connected) |
| DELETE | `/auth/google/calendar` | Owner | — | 204 (idempotent; revokes at Google and deletes the stored credential) |

**Errors:**
- 400: `OAUTH_STATE_INVALID` (unknown, expired, replayed, wrong binding or a login state: restart), `CONNECT_FAILED` (Google returned no refresh token or the Calendar scope was not granted: restart and accept all permissions), `VALIDATION_ERROR`
- 401: `UNAUTHORIZED`
- 403: `FORBIDDEN` (not the owner-astrologer)
- 503: `AUTH_NOT_CONFIGURED` (`GOOGLE_CALENDAR_REDIRECT_URI` unset), `GOOGLE_UNAVAILABLE`

## 2. Users

| Method | Path | Role | Body | Notes |
|---|---|---|---|---|
| GET | `/users/me` | Any | — | Current user and roles |
| PATCH | `/users/me` | Any | `{ displayName?, phone?, timezone? }` | Send at least one field. `phone` is E.164 (`+919876543210`) or `null`. `timezone` is IANA (`Asia/Kolkata`). |

## 3. Customer birth charts (C)

**Chart fields:**

| Field | Type and limits |
|---|---|
| `label` | string, up to 60 characters |
| `fullName` | string, up to 120 characters |
| `dateOfBirth` | `YYYY-MM-DD`, 1900-01-01 or later |
| `timeOfBirth` | `HH:MM` (24-hour) or `null` |
| `birthTimeUnknown` | boolean |
| `placeText` | string, up to 200 characters |
| `latitude` | number or `null` |
| `longitude` | number or `null` |
| `placeTimezone` | IANA zone or `null` |

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/customers/me/charts` | — | list |
| POST | `/customers/me/charts` | all fields | 201, chart |
| GET | `/customers/me/charts/:chartId` | — | chart |
| PATCH | `/customers/me/charts/:chartId` | any subset of the fields | chart |
| DELETE | `/customers/me/charts/:chartId` | — | 204. Returns 409 `CHART_IN_USE` if an upcoming booking uses the chart. |
| GET | `/customers/me/charts/:chartId/computed` | — | Computed sidereal chart (below) |
| GET | `/astrologer/bookings/:bookingId/chart` (A) | — | The same computed chart, built from the booking's chart snapshot. Returns 404 if the booking has no chart. |

**Computed chart** (calculated on request, not stored; ADR 0014):

- Fields: `{ calcVersion: "astro-1", zodiac: "SIDEREAL", ayanamsa: { name: "LAHIRI", degrees }, houseSystem: "WHOLE_SIGN", birthTimeKnown, utcInstant, ascendant, houses, planets[9], notes[] }`.
- Each planet: `{ name, longitude, sign, degreeInSign, nakshatra, pada, retrograde, house? }`. Rahu and Ketu use the mean node.
- Unknown birth time: positions are calculated for local noon, and `ascendant`, `houses` and `planet.house` are left out or `null`. The Moon may be off by about 6°.
- Errors: 409 `CHART_INCOMPLETE` if latitude, longitude or timezone is missing; 422 if the timezone is invalid; 404 if the chart is not yours.

## 4. Astrologer profile

| Method | Path | Role | Body |
|---|---|---|---|
| GET | `/astrologer` | Public | — Returns `{ displayName, bio, languages, updatedAt }` |
| GET | `/astrologer/profile` | A | — |
| PUT | `/astrologer/profile` | A | `{ displayName (≤80), bio? (≤2000 or null), languages: string[] (1–10, unique) }` |

### Services (ADR 0016)

Service object: `{ id, name, description, durationMinutes, pricePaise, currency, active, createdAt, updatedAt }`.

| Method | Path | Role | Body | Notes |
|---|---|---|---|---|
| GET | `/services` | Public | — | Active services, cheapest first |
| GET | `/astrologer/services` | A (owner) | — | All services, including inactive ones |
| POST | `/astrologer/services` | A (owner) | `{ name (1–80), description? (≤1000 or null), durationMinutes (15–480), pricePaise (>0) }` | 201 |
| PATCH | `/astrologer/services/:id` | A (owner) | any non-empty subset of the POST fields | Existing bookings keep their snapshot |
| DELETE | `/astrologer/services/:id` | A (owner) | — | Deactivates (`active: false`); the row is kept |

## 5. Availability

| Method | Path | Role | Input | Notes |
|---|---|---|---|---|
| GET | `/availability/slots` | Public | `?from=YYYY-MM-DD&to=YYYY-MM-DD` | Slots `{ startsAt, endsAt, available }`. Show only slots where `available: true` as bookable. |
| GET | `/availability/config` | Public | — | Price, timezone, booking window, hold minutes, refund tiers |
| POST | `/admin/config` | AD | full config plus `reason` | Publishes a new config version |
| GET | `/availability/blocks` | A, AD | `?from&to` | Blocked days and slots |
| POST | `/availability/blocks` | A, AD | `{ date, start?: "HH:MM", note? }` | Leave out `start` to block the whole day. Returns 409 `SLOT_HAS_BOOKINGS` if the time is already booked. |
| DELETE | `/availability/blocks/:blockId` | A, AD | — | 204 |

## 6. Bookings

**Booking object:**
```json
{ "id", "customerId", "chartId", "startsAt", "endsAt", "status", "holdExpiresAt", "paymentMethod",
  "pricePaise", "currency", "configVersion", "rescheduleCount",
  "serviceId": string | null, "serviceName": string | null, "serviceDurationMinutes": number | null,
  "proposal": { "startsAt", "endsAt", "expiresAt" } | null, "paymentId": string | null,
  "confirmedAt", "expiredAt", "cancelledAt", "cancellationReason", "createdAt" }
```

**Status values:**
- `PENDING_PAYMENT`
- `CONFIRMED`
- `AWAITING_COMPLETION`
- `COMPLETED`
- `NO_SHOW_REPORTED`
- `DISPUTED`
- `NO_SHOW_CUSTOMER`
- `NO_SHOW_ASTROLOGER`
- `EXPIRED`
- `CANCELLED_BY_CUSTOMER`
- `CANCELLED_BY_ASTROLOGER`
- `CANCELLED_BY_ADMIN`

**List query** (all three list endpoints): `?limit&cursor&status`.

### Customer (C)

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/bookings` | `{ startsAt, chartId, serviceId?, consent: { allow, textVersion } }` | 201. Holds the slot until `holdExpiresAt`; pay before then. With `serviceId` the price comes from the service and its name and duration are snapshotted; 404 unknown service, 409 `SERVICE_INACTIVE`, 400 if the service is longer than the slot. |
| GET | `/bookings` | — | Newest first, `meta.nextCursor` |
| GET | `/bookings/:bookingId` | — | Includes `chartSnapshot` |
| POST | `/bookings/:bookingId/abandon` | — | Releases an unpaid hold |
| POST | `/bookings/:bookingId/cancel` | `{ reason? }` | The refund follows the config refund tiers |
| POST | `/bookings/:bookingId/reschedule` | `{ startsAt }` | One free reschedule. Must be at least `rescheduleMinHours` before the start. |
| POST | `/bookings/:bookingId/proposal/accept` | — | Accepts the astrologer's proposed time |
| POST | `/bookings/:bookingId/proposal/decline` | — | Declines it |

### Astrologer (A)

| Method | Path | Body |
|---|---|---|
| GET | `/astrologer/bookings` | — |
| GET | `/astrologer/bookings/:bookingId` | — |
| POST | `/astrologer/bookings/:bookingId/cancel` | `{ reason? }` |
| POST | `/astrologer/bookings/:bookingId/propose` | `{ startsAt, reason? }` |

### Admin (AD)

| Method | Path | Body |
|---|---|---|
| GET | `/admin/bookings` | — |
| GET | `/admin/bookings/:bookingId` | — |
| POST | `/admin/bookings/:bookingId/cancel` | `{ reason }` (required) |

**Booking errors:**

| HTTP | Codes |
|---|---|
| 409 | `SLOT_UNAVAILABLE`, `ACTIVE_HOLD_EXISTS` (`details.bookingId` points to the existing hold: resume it), `NOT_RESCHEDULABLE`, `PROPOSAL_PENDING`, `RESCHEDULE_LIMIT_REACHED`, `SAME_SLOT`, `NO_OPEN_PROPOSAL`, `CONCURRENT_UPDATE` (reload), `INVALID_STATUS_TRANSITION` |
| 422 | `OUTSIDE_BOOKING_WINDOW`, `RESCHEDULE_TOO_LATE`, `VALIDATION_ERROR` |
| 503 | `CONFIG_MISSING` |

## 7. Payments (Razorpay)

| Method | Path | Role | Body | Response |
|---|---|---|---|---|
| POST | `/payments/orders` | C | `{ bookingId }` | 201 `{ keyId, orderId, amountPaise, currency, paymentId }`. Repeating the call for the same booking returns the same order. |
| POST | `/payments/verify` | C | `{ orderId, paymentId, signature }` | `{ outcome, payment, bookingStatus }` |
| GET | `/admin/payments/:paymentId/refunds` | AD | — | list |
| POST | `/admin/payments/:paymentId/refunds` | AD | `{ amountPaise, reason (3–500) }` | 201 |

### Checkout flow

1. `POST /payments/orders` with `{ bookingId }`.
2. Open Razorpay Checkout with:
   - `key: keyId`
   - `order_id: orderId`
   - `amount: amountPaise`
   - `currency`
3. In the Razorpay `handler`, send `POST /payments/verify` with the response fields mapped like this:
   - `razorpay_order_id` → `orderId`
   - `razorpay_payment_id` → `paymentId`
   - `razorpay_signature` → `signature`
4. Show the booking as confirmed only when `bookingStatus === "CONFIRMED"`.
   - If verify fails or the tab closes, the server webhook still confirms the payment.
   - Poll `GET /bookings/:id` for a few seconds before showing an error.

**Errors:**
- 409: `BOOKING_NOT_PAYABLE` (hold expired, already paid, or not awaiting payment), `PAYMENT_NOT_CAPTURED`, `REFUND_EXCEEDS_CAPTURED`
- 422: `INVALID_SIGNATURE`
- 503: `PAYMENTS_NOT_CONFIGURED`

`POST /payments/webhooks/razorpay` is server-to-server only. The frontend never calls it.

## 8. Consultations

One consultation is created automatically for each confirmed booking. It can take up to one maintenance run to appear.

**Consultation object:**
```json
{ "id", "bookingId", "status", "bookingStatus", "startsAt", "endsAt",
  "meetReady": true, "meetJoinUrl": "https://meet.google.com/…" | null,
  "startedAt", "endedAt", "transcriptStatus" }
```
- `meetJoinUrl` goes only to the customer and the astrologer. Admins always get `null`, and every admin view is audited.
- While `meetReady` is `false`, show "Meeting link being prepared".

| Method | Path | Role | Body | Notes |
|---|---|---|---|---|
| GET | `/consultations` | Any | — | The caller's own consultations. Admins see all. |
| GET | `/consultations/:id` | Any (party or AD) | — | Returns 404 if the caller is not a party |
| POST | `/consultations/:id/start` | A | — | Allowed from 10 min before `startsAt` until `endsAt` |
| POST | `/consultations/:id/end` | A | — | — |
| GET | `/consultations/:id/consent` | party | — | `[{ scope, textVersion, givenAt, withdrawnAt, effective }]` |
| PUT | `/consultations/:id/consent` | C | `{ scope: "TRANSCRIPTION" \| "AI_PROCESSING", allow, textVersion }` | Withdrawal is locked once `startsAt` passes |
| POST | `/consultations/:id/segments` | party | `{ segments: [{ sequence, startMs, endMs, text (≤2000), language? }] }` | 202 `{ received, accepted }`. Duplicate `sequence` values are ignored. Allowed from 5 min before `startsAt` to 15 min after `endsAt`, and only with transcription consent. |

**Errors (all 409):**
- `OUTSIDE_SESSION_WINDOW`
- `CONSULTATION_STATE`
- `BOOKING_NOT_ACTIVE`
- `CONSENT_LOCKED`
- `CONSENT_REQUIRED`
- `TRANSCRIPT_CLOSED`

## 8a. Consultation intelligence (Phase 8)

AI summaries are generated after a session ends, but only with AI_PROCESSING consent. The merged transcript is deleted after processing, or after 7 days at most.

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/consultations/:id/intelligence` | C, A, AD | `{consultationId, transcriptStatus, processing, summary, insights[]}`. Non-party → 404 |
| DELETE | `/consultations/:id/summary` | C (owner) | Hides the summary from the customer |
| GET | `/me/consultation-history` | C | `{customerId, timeline[], otherInsights[]}` |
| GET | `/customers/:id/consultation-history` | A, AD | Same shape; admin access is audited |
| POST | `/admin/consultations/:id/ai/retry` | AD | 202. 409 `TRANSCRIPT_UNAVAILABLE` / `AI_JOB_ACTIVE` |

`processing.status`: QUEUED, RUNNING, WAITING_QUOTA, SUCCEEDED, FAILED, SKIPPED_NO_CONSENT. Insight `type`: KEY_POINT, RECOMMENDATION, FOLLOW_UP.

## 8b. Reports, notifications, reviews, analytics (Phase 9)

- Astrologer: `POST /consultations/:id/reports` (new draft version), `PATCH /reports/:id`, `POST /reports/:id/approve`, `POST /reports/:id/release` (503 when storage is not configured)
- Owner astrologer only: `PUT /reports/:id/attachment`. The raw body is a PDF (`Content-Type: application/pdf`, starts with `%PDF-`, at most 10 MB), sent before release. A new upload replaces the old one. Errors: 400 for a bad type, signature or size; 403 if the caller is not the owner; 409 if the report is already released; 503 if storage is not configured. Release hands over the generated PDF and the attachment together, or neither (409 `REPORT_ATTACHMENT`).
- `GET /consultations/:id/reports` (a customer sees only RELEASED reports), `GET /reports/:id/download` returns `{url, attachmentUrl, expiresInSeconds: 300}` (`attachmentUrl` is null when there is no attachment). Report views include `hasAttachment`
- `GET /me/notifications`, `POST /me/notifications/:id/read`
- `GET /reviews` (public), `POST /bookings/:id/review` `{rating 1-5, comment?}`, `POST /reviews/:id/report`
- `GET /admin/reviews/reported`, `POST /admin/reviews/:id/hide|unhide` `{reason}`
- `GET /admin/analytics/overview?from=&to=`

## 9. Admin users (AD)

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/admin/users` | — | `?limit&cursor&status` |
| POST | `/admin/users/:userId/suspend` | `{ reason }` | Returns 409: `CANNOT_MODERATE_SELF`, `PROTECTED_ACCOUNT`, `INVALID_STATUS_TRANSITION` |
| POST | `/admin/users/:userId/reactivate` | `{ reason? }` | — |

### System monitoring and maintenance (AD)

Uses the admin's own access token. The cron secret is never needed in the browser.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/admin/system/metrics` | — | `{ at, uptimeSeconds, database: { ok, latencyMs }, memory: { rssBytes, heapUsedBytes }, users: [{ role, status, count }], bookingsByStatus }`. `role` is the stored role; allow-listed admins are stored as their base role |
| GET | `/admin/system/jobs` | — | `{ outbox, aiJobs, notificationDeliveries }`, each `{ byStatus, recentFailures }` (latest 20 `FAILED` rows, error text cut to 200 characters) |
| POST | `/admin/system/maintenance` | — | 202 with the same result as the cron run. Rate limit 10/min. Every run, success or failure, writes an `admin_actions` row (`MAINTENANCE_RUN`, target `SYSTEM`). 503 `SERVICE_UNAVAILABLE` if maintenance is not wired |

---

## 10. Frontend clarifications (2026-12-17)

- **Booking `paymentId`:** `null` until checkout creates a payment (one payment per booking). Present on all booking lists, `GET /bookings/:id` (customer), the astrologer get and the admin get; not on mutation responses. Use it for the admin refund routes.
- **Booking lists:** `?status=` takes one booking status. `chartSnapshot` appears only on single-booking views and the astrologer list.
- **Cancel** returns the booking view plus `refundPercent`. **Propose / accept / decline** return the booking view with `proposal`.
- **Payments:** a bad signature returns `INVALID_SIGNATURE`. No `Idempotency-Key` header is read anywhere.
- **Sessions:** `[{ id, ip, userAgent, createdAt, lastUsedAt, expiresAt, current }]`.
- **`GET /consultations`:** no filters or cursor; at most 50, newest `startsAt` first.
- **Intelligence:** `{ consultationId, transcriptStatus, processing | null, summary | null, insights[] }`. Customer history: `{ customerId, timeline[], otherInsights[] }`.
- **Booking config:** `timezone, slotTimes[{start,end}], windowStartDays, windowEndDays, holdMinutes, rescheduleMinHours, refundPolicy{tiers[{minHours,percent}]}, sessionPricePaise, currency, reminderOffsetMinutes`. Admin PATCH accepts any subset and requires `reason`.

## End-to-end customer journey

1. Sign in (§1). Call `GET /users/me`.
2. Create a chart: `POST /customers/me/charts`.
3. Pick a slot: `GET /availability/config` and `GET /availability/slots`.
4. Hold the slot: `POST /bookings`. Show a countdown to `holdExpiresAt`.
5. Pay: `POST /payments/orders` → Razorpay Checkout → `POST /payments/verify` (§7).
6. Before the session: `GET /consultations` shows the consultation. Set consent with `PUT …/consent`.
7. At session time: open `meetJoinUrl`. The astrologer calls `…/start`.
8. During the session: transcript segments are posted to `…/segments`.
9. After the session: the astrologer calls `…/end`. Then `GET /consultations/:id/intelligence` returns the AI summary (§8a).
