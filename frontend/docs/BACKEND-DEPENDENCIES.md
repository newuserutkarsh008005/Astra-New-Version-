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
| D1 | **Astrologer profile not seeded.** `GET /api/v1/astrologer` returns 404 `NOT_FOUND` locally. | Phase 2 shows an honest empty state; the nav item stays hidden until the profile exists. |

## Local sign-in verified (2026-12-17)
Google sign-in works end to end against the local backend: frontend on `http://localhost:5173`, backend on `:3000`, `GOOGLE_OAUTH_REDIRECT_URI=http://localhost:5173/auth/callback`, and the same URI added to the Google OAuth client's Authorized redirect URIs. Each deployed environment needs its own `<frontend-origin>/auth/callback` registered the same way.
