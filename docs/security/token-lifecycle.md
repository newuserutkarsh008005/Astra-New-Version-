# Token and session lifecycle

Decision record: ADR 0008. Code: `src/modules/auth/service.js`, `src/core/security/jwt.js`, `src/core/middleware/require-auth.js`.

## Tokens

| Token | Form | Lifetime | Stored | Sent as |
|---|---|---|---|---|
| Access token | JWT, HS256, `JWT_ACCESS_SECRET`; claims `sub`, `sid`, `iss`=`aud`=`astra-api`, `iat`, `exp` | 15 minutes (30 s clock skew allowed) | Not stored | `Authorization: Bearer …` |
| Refresh token | 32 random bytes, base64url (opaque) | Until the session expires | Only `HMAC-SHA256(JWT_REFRESH_SECRET, token)` in `refresh_tokens.tokenHash` (unique) | JSON body of `POST /auth/refresh` |
| Session | `sessions` row; one session = one refresh-token family | Fixed 30 days from sign-in; refresh does not extend it | Row with `revokedAt`, `revokeReason`, `lastUsedAt`, trimmed IP and user agent | Its id is the `sid` claim |

Responses that carry tokens send `Cache-Control: no-store`. Tokens never appear in URLs or logs (tested by "log redaction" in `test/modules/auth/auth.test.js`).

## Lifecycle

1. **Sign-in** (`oauth-flows.md`): one transaction creates or updates the user, creates the session and the first refresh token, and writes `LOGIN_SUCCESS`.
2. **Each request:** `requireAuth` verifies the JWT (HS256 only, issuer, audience, expiry), then loads the session with its user by primary key. It rejects a missing, foreign, revoked or expired session (401) and a non-`ACTIVE` user (403). Revocation and suspension therefore act on the next request, not after 15 minutes.
3. **Refresh:**
   - Unknown token → 401 `INVALID_REFRESH_TOKEN`.
   - Token already rotated or revoked → **reuse**: the whole session and all its tokens are revoked (`REFRESH_TOKEN_REUSE`), then 401.
   - Session revoked or expired → 401. User not `ACTIVE` → 403 `ACCOUNT_DISABLED`.
   - Otherwise, in one transaction: a guarded update marks the token rotated (`WHERE rotatedAt IS NULL AND revokedAt IS NULL`; if no row changes, it is treated as reuse), the session's `lastUsedAt` is updated, a new token is created with the session's expiry, and the role is re-resolved (`ROLE_CHANGED` if it changed).
   - **No grace window:** two parallel refreshes with one token give one success and end the session. Frontend contract: run refresh single-flight.
4. **Logout** revokes the current session (`LOGOUT`). **Logout-all** revokes every session of the user (`LOGOUT_ALL`). **DELETE /auth/sessions/:id** revokes one own session (`SESSION_REVOKED`), 404 for any other id.
5. **Expiry:** a session and all its refresh tokens stop working 30 days after sign-in.

Revoke reasons stored in `sessions.revokeReason`: `LOGOUT`, `LOGOUT_ALL`, `USER_REVOKED`, `REFRESH_TOKEN_REUSE`, `ADMIN_SUSPENDED` (Phase 4: an admin suspended the user; every live session is revoked in the suspend transaction, and reactivation does not restore them).

## Not yet implemented

- **Clean-up of expired rows** (`oauth_states`, expired or revoked sessions and refresh tokens): a pg-boss job arrives with the worker process (Phase 5 introduces the worker for booking expiry jobs). Until then the rows are inert: every lookup checks expiry. Status: **Planned**.
- **Suspension endpoint** (admin sets `users.status`): Phase 4 or the admin module. Suspension is already honoured everywhere above.
- **Revoking other sessions on email change:** email comes only from Google and is refreshed at sign-in; there is no user-initiated email change.

## Tests

`test/modules/auth/auth.test.js` (real PostgreSQL): rotation and reuse, concurrent refresh, 30-day expiry, suspended users, tampered/expired/foreign-secret access tokens, logout, logout-all, session listing and revocation including cross-user 404. `test/core/security/jwt.test.js`: `alg: none`, algorithm substitution, wrong issuer/audience/secret, expiry and skew.
