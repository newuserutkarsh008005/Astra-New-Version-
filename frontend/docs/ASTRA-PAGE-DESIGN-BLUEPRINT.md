# ASTRA Page Design Blueprint — four core pages

Status: **DRAFT for review** (2026-12-17). Uses `ASTRA-DESIGN-SYSTEM.md`. Prototypes: `frontend/prototypes/index.html` (dev only, placeholder data, not wired to API).

Shell (all pages): left sidebar (lg+), 72px rail (md), bottom nav + "More" sheet (sm). Brand "ASTRA" wordmark top-left in Space Grotesk tracking 0.2em with a small gold star glyph. Page header = breadcrumb (meta) + one `h1`.

---

## 1. Home

**Purpose:** orient in five seconds: *who am I here, what's next, what should I do.*

**Composition (lg):** two-column editorial, 7/5 split.
- Left: greeting (Cormorant display, "Good evening, {displayName}"), one-line status sentence ("Your next consultation is in 3 days." / "You haven't booked yet."). Below: **Next consultation** as a horizontal band (date in large numerals, time, status badge, primary action), not a card. Then **Recommended actions** as a short ordered list (max 3) with hairlines. Then **Recent activity** (last 5 notifications, meta timestamps).
- Right: **Celestial identity panel**, the single midnight block: primary chart label, birth date, time (or "time unknown"), place, coordinates in mono, and an empty cartographic ring ornament. Explicit line: "Stored details · chart calculation not available yet". Below the panel, plain (not boxed): **Your astrologer** row (name, languages, "Book a session" quiet link), then **Shortcuts** (New birth chart, Book, Consultation history).

**sm:** single column order: greeting → next consultation → identity panel → actions → astrologer → activity.

**Interactions:** "Join" only appears when a consultation's join window is open (from `/consultations`); otherwise status text. Recommended actions are derived, not fabricated: no chart → "Add your birth details"; chart but no booking → "Book your first consultation"; pending payment → "Complete payment before hold expires (mm:ss)"; proposal present → "Respond to reschedule proposal".

**States:**
- Loading: skeleton per region (regions load independently).
- Empty: no charts → identity panel becomes an invitation ("Your sky starts with a birth date.") + Add chart button. No bookings → band says "Nothing booked" + Book.
- Error: region-level ErrorState with Retry and requestId; other regions remain usable.

**API:** `GET /users/me` (displayName) · `GET /customers/me/charts` (first/primary = most recently updated; there is no "primary" flag → open question) · `GET /bookings?limit=5` (next upcoming by startsAt, status) · `GET /consultations` (join window) · `GET /me/notifications?limit=5` · `GET /astrologer`.

---

## 2. Your Astrologer

**Purpose:** trust and a single clear path to booking. No discovery; one person.

**Composition (lg):** profile header spanning content: monogram disc (initials from `displayName`, **no photo**: API has none), name in Cormorant display, languages as plain mono list. Right-aligned **booking aside** (sticky): session price (numeral), duration (from slot times), next available slot, primary "Book a session".
- Body left column (8/12): **About** (`bio`, max 68ch, paragraphs preserved). **Reviews**: summary line (average to one decimal, gold stars, count) then list of reviews (rating, comment, date). "Show more" uses cursor if available.
- Nothing rendered for credentials, experience years, specialties: fields don't exist.

**sm:** header → booking block (not sticky; a sticky bottom bar "₹X · Book" appears after scrolling past it) → About → Reviews.

**States:**
- Loading: skeleton header + aside.
- Astrologer 404 (not configured): full-page EmptyState "Your astrologer's profile isn't published yet." No booking button.
- No reviews: "No reviews yet." (never show 0.0 stars).
- No slots in window: aside shows "No open times in the next 30 days" + no CTA.
- Price missing in config: hide price and CTA, show "Booking opens soon" (never invent price).

**API:** `GET /astrologer` → `{displayName, bio, languages, updatedAt}` · `GET /reviews` → `{summary:{count, averageRating}, items:[{rating, comment, createdAt}]}` · `GET /availability/config` (sessionPricePaise, currency, timezone) · `GET /availability/slots?from&to` (first `available:true`).

---

## 3. Birth Charts

**Purpose:** manage stored birth details with cartographic precision; never imply calculation.

### 3a. List
- Header: h1 "Birth charts" + primary "New chart".
- List as a **ledger**, not a card grid: each row = label (Space Grotesk), full name, date of birth, time (or "Time unknown" badge), place, coordinates in mono; row actions (Edit, Delete) in an overflow menu. Row click → detail.
- sm: rows stack into two-line entries; actions in menu.

### 3b. Detail
- Split: left **Stored details** data panel (label, full name, date, time / unknown, place text, latitude, longitude, timezone, last updated). Right **Chart** area: a cartographic frame (concentric rings, 12 empty house divisions drawn as a neutral grid, coordinates printed on the rim) with a clearly labelled notice: **"Calculated chart: not available. ASTRA stores your birth details; planetary placements are not calculated yet."** No planets drawn.
- Actions: Edit (drawer), Delete (confirm dialog), "Use for booking" (→ booking step 1 with chart preselected).

### 3c. Create / edit (drawer on lg, full page on sm)
Fields: Label* (≤60), Full name* (≤120), Date of birth* (native date, 1900–today), Time of birth (HH:MM) with checkbox "I don't know the birth time" (disables time, sets `birthTimeUnknown`), Place* (text ≤200), Latitude/Longitude (optional numeric, advanced disclosure), Timezone (optional IANA select). No geocoding (no API) → place is free text; documented gap.

**States:** loading ledger skeleton; empty: "No birth charts yet" + New chart; error per region; delete 409 `CHART_IN_USE` → dialog stays open with message "This chart is linked to a booking and can't be deleted."; validation errors mapped from `error.details` to fields.

**API:** `GET/POST /customers/me/charts`, `GET/PATCH/DELETE /customers/me/charts/:chartId`.

---

## 4. Booking

**Purpose:** a calm, linear, reversible flow to a held slot, then hand-off to payment.

**Steps:** 1 Chart → 2 Date → 3 Time → 4 Review → *Continue to payment* (step 5 is the payment hand-off, not designed here; payment logic stays on the backend/Razorpay).

**Composition (lg):** progress indicator top; main column (7/12) shows the current step; right **summary panel** (5/12, midnight, sticky) accumulates choices: chart, date, time (in user TZ + astrologer TZ if different), duration, price, refund policy summary from config tiers. No 3D, no ambient animation; steps slide 16px + fade (opacity only under reduced motion).
- Step 1: radio list of charts (ledger rows) + "Add a new chart" link (opens drawer, returns).
- Step 2: month grid limited to `windowStartDays..windowEndDays`; days with zero available slots disabled.
- Step 3: slot rows for chosen day (time range mono, "Taken" disabled).
- Step 4: review summary, consent checkbox with draft text **(consent-v1, NOT APPROVED, flagged in UI as draft until legal sign-off)**, "Hold this time" primary → `POST /bookings`. On success: hold countdown (mm:ss from `holdExpiresAt`) + "Continue to payment".

**sm:** progress collapses to "Step 2 of 4 · Date" + bar. Summary becomes a collapsible bar pinned above the action button.

**States:** slots loading skeleton grid; slot conflict 409 at hold → back to step 3 with "That time was just taken"; hold expired → banner + return to step 2; no price → flow blocked with explanation.

**API:** `GET /customers/me/charts` · `GET /availability/config` · `GET /availability/slots?from&to` · `POST /bookings {startsAt, chartId, consent:{allow, textVersion}}` → `{id, holdExpiresAt, pricePaise, currency, status:'PENDING_PAYMENT'}` · `POST /bookings/:id/abandon` (Back after hold) · then `POST /payments/orders` (payment phase).

---

## Shared components introduced
Sidebar / Rail / BottomNav + MoreSheet · PageHeader · IdentityPanel · NextConsultationBand · ActionList · ActivityList · LedgerRow · DataPanel (stored vs calculated) · CartographicFrame (empty, decorative) · Monogram · RatingStars · BookingAside · StepProgress · DayGrid · SlotList · SummaryPanel · HoldCountdown · ConfirmDialog · ChartDrawer.

## Data gaps / open questions
1. No astrologer photo / credentials field → monogram used. Add fields? (backend decision)
2. Astrologer not seeded locally (D1) → cannot verify Your Astrologer with real data.
3. No chart calculation → cartographic frame stays empty.
4. No "primary chart" flag → Home uses most recently updated chart. Acceptable?
5. No geocoding → place is free text, lat/long manual.
6. Consent text `consent-v1` not approved.
7. Reviews carry no reviewer name → anonymous by design?
