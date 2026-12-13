# Phase 4 completion: customer and astrologer management

Date: 2026-12-14. Status: **Tested** against local PostgreSQL 14. **Not verified** on Neon or in CI.

ASTRA has one owner-astrologer (ADR 0004, R-AST-1). So the §15 tasks for onboarding many astrologers, verifying them and listing them do not apply. Phase 4 was built in reduced form, as described below. **This reduction needs the owner's confirmation**, together with ADR 0004 itself.

## Acceptance criteria (ARCHITECTURE.md §15, Phase 4)

| Criterion | Evidence | Result |
| --- | --- | --- |
| Customer and astrologer lifecycles are consistent | Both lifecycles are the one `User.status` lifecycle (`ACTIVE` ↔ `SUSPENDED`), changed only by a guarded `updateMany` inside a transaction (`src/modules/users/admin.js`). `test/modules/admin/moderation.test.js`: "suspends a user: revokes sessions, records admin action and audit, and locks the user out", "reactivates a suspended user and refuses to reactivate an active one". `test/modules/astrologers/astrologers.test.js`: "hides the public profile while the astrologer is suspended, and when none is configured". | Met |
| Verification status is auditable | There is no astrologer verification (ADR 0004): the single astrologer is configured through `ASTROLOGER_EMAILS`, and a role change already writes `ROLE_CHANGED` (Phase 3). The status that does exist, suspension, is auditable: each change writes an `admin_actions` row (actor, before, after, reason) and a `USER_SUSPENDED` / `USER_REACTIVATED` audit row in the same transaction. The moderation test asserts both rows. | Met for account status. Verification itself is **not applicable** (ADR 0004). |
| Sensitive profile operations are permission-protected | `test/modules/customers/charts.test.js`: "rejects unauthenticated requests with 401 and non-customers with 403", "hides another customer's chart behind 404 for read, update and delete", "never writes birth details to the logs". Astrologers: "lets only the astrologer read or write the own profile". Admin: "rejects unauthenticated callers with 401 and non-admins with 403", "refuses self-moderation, protected admins, unknown or malformed ids and missing reasons". Rows in `docs/security/permission-matrix.md`. | Met |

## Tasks

| Task | Status (§18) | Where |
| --- | --- | --- |
| Customer profiles | IMPLEMENTED AND VERIFIED | Name, phone and time zone stay on `User` (`PATCH /users/me`, Phase 3). New in Phase 4: birth charts, several per customer (D-15), at `/customers/me/charts[/:chartId]` (`src/modules/customers/`). Deleting a chart that an upcoming booking uses is refused with 409 `CHART_IN_USE` ("refuses to delete a chart used by an upcoming booking, but allows it after only past bookings"). |
| Astrologer profiles | IMPLEMENTED AND VERIFIED | `GET /astrologer` (public, no ids or email), `GET`/`PUT /astrologer/profile` (ASTROLOGER only, upsert) in `src/modules/astrologers/`. The photo waits for `documents` (Phase 9). |
| Astrologer onboarding | NOT IMPLEMENTED: not applicable (ADR 0004) | The astrologer is the owner, set by `ASTROLOGER_EMAILS`. |
| Verification workflows | NOT IMPLEMENTED: not applicable (ADR 0004) | As above. |
| Specializations and languages | PARTIALLY IMPLEMENTED | Languages: a list on the profile. Specializations: free text in the bio, because with one astrologer there is nothing to filter by. |
| Profile status | IMPLEMENTED AND VERIFIED | `User.status`; `requireAuth` reads it on every request, so suspension takes effect at once (Phase 3). |
| Administrative moderation | IMPLEMENTED AND VERIFIED | `GET /admin/users` (keyset cursor, optional status filter), `POST /admin/users/:userId/suspend` (reason required) and `/reactivate` in `src/modules/admin/`. Suspension revokes every session (`ADMIN_SUSPENDED`). An admin cannot suspend themselves or an address on `ADMIN_EMAILS`. |

## Deliverables

| Deliverable | Location |
| --- | --- |
| Customer module | `src/modules/customers/` |
| Astrologer module | `src/modules/astrologers/` |
| Admin module (user moderation only; the rest is Phase 10) | `src/modules/admin/`, plus `src/modules/users/admin.js` for the user-side queries |
| Verification workflows | Not applicable (ADR 0004) |
| Access-control tests | `test/modules/customers/charts.test.js` (6), `test/modules/astrologers/astrologers.test.js` (4), `test/modules/admin/moderation.test.js` (5), shared helper `test/modules/sign-in.js` |
| Documentation | `docs/security/permission-matrix.md`, `audit-events.md`, `token-lifecycle.md`; `docs/api/CONVENTIONS.md` (strict validation, cursor pagination, the 409 domain codes); `docs/architecture/MODULES.md` |

Phase 4 added no npm dependencies and no migration: the Phase 2 schema already had `birth_charts`, `astrologer_profiles` and `admin_actions`.

## Test runs (this session)

```
$ TEST_DATABASE_URL=postgresql://astra@localhost:5433/astra_test node --test --test-concurrency=1 "test/**/*.test.js"
ℹ tests 167  ℹ suites 41  ℹ pass 167  ℹ fail 0  ℹ cancelled 0  ℹ skipped 0   (exit 0)

$ prisma migrate deploy                      # fresh database astra_clean
All migrations have been successfully applied.

$ prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
astra_dev, astra_test, astra_clean: No difference detected.   (exit 0)

$ npm run lint
npm error Missing script: "lint"             # the project has no linter configured
```

The suite includes `test/architecture/boundaries.test.js`. The admin module reaches `users` and `auth` only through their `index.js`.

## Corrections to earlier documents

- `docs/architecture/MODULES.md` had put `services`, `packs` and `availability` in Phase 4 and `admin` in Phase 10. §15 puts services and availability in Phase 5 and "administrative moderation" in Phase 4. The table now follows §15.
- `docs/api/CONVENTIONS.md` said unknown fields were stripped. Every schema is `.strict()`, so unknown fields get 422. The document now says so.

## Open for Phase 5

- The booking transaction must lock the chart row it references (`FOR SHARE` or stronger) to pair with the chart delete's `FOR UPDATE`. `bookings.chartId` is `ON DELETE SET NULL`, so the database alone would not stop the delete. Recorded in `docs/architecture/MODULES.md` §2.
- Astrologer and admin access to a customer's birth details (permission matrix, planned row) comes with bookings.

## Blocked or not verified

- **Needs the owner:** confirmation of the reduced scope above (ADR 0004). `ASTROLOGER_EMAILS` and `ADMIN_EMAILS` are empty, so in a real deployment there is no astrologer and no admin yet.
- Admin listing of users is not audited (reading the list is not sensitive-data access under `docs/security/audit-events.md`). Revisit if the owner wants it.
- CI has not run, because nothing has been pushed. Nothing has been applied to Neon.
