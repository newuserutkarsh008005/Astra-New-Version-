# Security audit events

Table: `security_audit_logs` (owned by the auth module). Writer: `recordAudit` in `src/modules/auth/audit.js`, which rejects event names that are not in the catalogue below.

Each row: `event`, `userId` (nullable; set to null if the user row is ever deleted), `ip` (≤ 64 characters), `userAgent` (≤ 300 characters), `metadata` (JSON), `createdAt`. Indexed by `(userId, createdAt)` and `(event, createdAt)`.

**Metadata never contains** tokens, authorization codes, OAuth state/nonce/binding values, email addresses or provider payloads; only ids and short reason codes.

## Catalogue (Phases 3–5)

| Event | When | `userId` | `metadata` |
|---|---|---|---|
| `LOGIN_SUCCESS` | Google sign-in completed, session created | yes | `{ sessionId, newUser }` |
| `LOGIN_FAILED` | Code exchange or ID-token check failed, or email belongs to another account | no | `{ reason }`: an adapter reason such as `id_token_nonce`, `email_not_verified`, `invalid_grant`; `unavailable:<timeout\|network\|status_NNN\|invalid_json\|jwks_invalid>` for Google outages; `email_in_use` |
| `LOGIN_REFUSED` | A suspended or deleted account signed in with Google | yes | `{ status }` |
| `OAUTH_STATE_INVALID` | Callback with unknown, expired or replayed state, a wrong browser binding, or an undecryptable verifier | no | `{ reason: 'state' \| 'binding' \| 'verifier' }` |
| `REFRESH_TOKEN_REUSE` | A rotated or revoked refresh token was presented; the session was revoked | yes | `{ sessionId }` |
| `ROLE_CHANGED` | The allow-list role differs from the stored role at sign-in or refresh | yes | `{ from, to, source: 'login' \| 'refresh' }` |
| `LOGOUT` | `POST /auth/logout` | yes | `{ sessionId }` |
| `LOGOUT_ALL` | `POST /auth/logout-all` | yes | `{ sessions }` (count revoked) |
| `SESSION_REVOKED` | `DELETE /auth/sessions/:id` | yes | `{ sessionId, current }` |
| `USER_SUSPENDED` | An admin suspended the user (`POST /admin/users/:userId/suspend`) | the suspended user | `{ actorId, sessionsRevoked }` |
| `USER_REACTIVATED` | An admin reactivated the user | the reactivated user | `{ actorId, sessionsRevoked: 0 }` |
| `CONFIG_CHANGED` | An admin created a new booking configuration version (`POST /admin/config`) | the admin | `{ version, fields }` (names of the fields in the patch, not their values) |
| `ADMIN_BOOKING_ACCESS` | An admin listed bookings, viewed one booking (which includes the customer's chart snapshot) or cancelled one | the admin | `{ action: 'LIST', count }`, `{ action: 'VIEW', bookingId }` or `{ action: 'CANCEL', bookingId }` |
| `ADMIN_CONSULTATION_ACCESS` | An admin viewed a consultation (no join link is returned) | the admin | `{ consultationId }` |
| `GOOGLE_CALENDAR_CONNECTED` | The owner connected Google Calendar | the owner | `{ scopes }` |
| `GOOGLE_CALENDAR_CONNECT_FAILED` | Calendar connect failed (no refresh token, scope missing, Google error) | the owner | `{ reason }` |
| `GOOGLE_CALENDAR_DISCONNECTED` | The owner disconnected Google Calendar | the owner | none |

Audit rows that belong to a business action are written in the same transaction as the action (sign-in, refresh, reuse, logout, session revoke, suspend, reactivate, configuration change, admin booking cancellation). Admin booking reads write their row right after the read; a failed audit write fails the request. Moderation, configuration changes and admin booking cancellations also write an `admin_actions` row (actor, action, target, before/after status, reason) in that transaction; the free-text reason lives only there, not in audit metadata. Rows for rejected attempts are written on their own, since there is no action to join.

## Planned

| Event | Phase |
|---|---|
| Admin access to transcripts, recordings or AI insights (birth-details access through bookings is live as `ADMIN_BOOKING_ACCESS`) | 7, 8 (`admin_actions`, `document_access_logs`) |

## Retention

`docs/database/RETENTION.md`: audit tables are kept with the records they audit. Rows that hold IP addresses and user agents are personal data. A fixed retention period (for example 12 months for rows with no user) still has to be chosen before production (open item, tracked with the other retention decisions).
