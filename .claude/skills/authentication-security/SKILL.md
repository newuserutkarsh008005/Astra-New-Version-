---
name: authentication-security
description: Authentication, authorization and application security for ASTRA. Use when working on registration, login, Google OAuth, sessions, JWT/refresh tokens, password handling, email verification, account recovery, RBAC, resource-ownership checks, rate limiting, secret handling, encryption of stored credentials, or security audit logging.
---

# Authentication and Security (ASTRA)

## Purpose and activation
Builds secure identity and access management (Phase 3) and enforces security rules in every later phase. Activate for anything in `modules/auth`, `modules/users`, `core/security`, authorization middleware, or any endpoint that exposes customer, astrologer, consultation, recording, transcript or report data.

Reference: ARCHITECTURE.md §6.1, §8.2, §10, Phase 3 in §15.

## ASTRA-specific rules
1. **Roles:** at minimum CUSTOMER, ASTROLOGER and ADMIN. The final role list and permission matrix are Phase 0/3 deliverables (`docs/security/permission-matrix.md`). Do not invent roles ad hoc.
2. **Authorization has two parts:** the role check and the **resource-ownership** check. A customer accesses only their own bookings, consultations, transcripts and reports. An astrologer accesses only consultations assigned to them, and only the data the permission matrix allows. Admin access is logged.
3. **Google login and Google Meet authorization are separate flows** (§8.2), with separate scopes, token storage and revocation. Login requests only identity scopes.
4. **Tokens:** short-lived access tokens; opaque refresh tokens stored **hashed** in the database, with rotation on every use and **reuse detection** (reusing a rotated token revokes the whole token family or session). Logout revokes the session server-side.
5. **Passwords** (if enabled): a slow adaptive hash (argon2id preferred, bcrypt acceptable), chosen once in Phase 3. Never store or log plaintext.
6. **OAuth:** a `state` parameter stored server-side (OAuthState) and single-use with an expiry; PKCE; nonce and ID-token validation (issuer, audience, expiry, signature). Link accounts by verified provider account ID, not by email alone.
7. **One-time tokens** (email verification, password reset) are random, stored hashed, single-use, short-lived, and invalidated when the password changes.
8. **Secrets** come only from validated env config. Provider refresh tokens (for example Google Meet) are encrypted at rest using an app key from env, with a documented key-rotation approach.

## Workflow
1. Check the permission matrix for the resource. Extend the matrix first if it is missing.
2. Implement authentication and session logic in `modules/auth` and identity lifecycle in `modules/users`. Do not duplicate across them.
3. Write authorization as reusable middleware (`requireAuth`, `requireRole`) plus an ownership check in the service that loads the resource (scoped queries such as `where: { id, customerId: principal.customerId }`).
4. Add audit events for login, failed login, logout, token reuse, password change or reset, role change and admin access to sensitive data.
5. Test the negative paths first (see Testing).

## Design patterns
- **Scoped repository queries:** load the resource *with* the owner filter, and return 404 (not 403) when it is not owned, to avoid revealing that a resource exists, unless the matrix says otherwise.
- **Session table plus refresh-token family:** `Session(id, userId, createdAt, lastUsedAt, revokedAt, userAgent/ip summary)`; `RefreshToken(id, sessionId, tokenHash, replacedById, expiresAt, revokedAt)`.
- **Concurrent refresh:** rotate inside a transaction with a guarded update (`WHERE id = ? AND revokedAt IS NULL AND replacedById IS NULL`). Decide and document whether a small grace window is allowed for legitimate parallel refreshes.
- **Cookies,** if used: `HttpOnly`, `Secure`, `SameSite` set deliberately, and CSRF protection for cookie-authenticated state-changing requests.
- **Uniform responses** for login failure, registration of an existing email and reset requests (no account enumeration).

## Common mistakes to avoid
- Trusting `userId` or `role` from the request body or query instead of the verified principal.
- Checking role but not ownership.
- Long-lived JWTs with no revocation path, or storing refresh tokens in plaintext.
- `jwt.decode` instead of verify. Not pinning the accepted algorithm.
- Reusing Google login tokens for Meet API calls, or requesting Meet scopes at login.
- Logging tokens, OTPs, reset links, passwords or full auth headers.
- Rate limiting only by IP for credential endpoints (also limit per account identifier).

## Security considerations
- Rate limit login, registration, OTP or verification, reset and refresh.
- Constant-time comparison (`crypto.timingSafeEqual`) for token and signature checks.
- Normalize emails (trim, lowercase) before uniqueness checks.
- Security-relevant changes (password, email, role) revoke the user's other sessions.
- Keep dependencies on auth libraries minimal and pinned. Review them before adding.

## Testing requirements
- Unauthenticated → 401; wrong role → 403; another user's resource → 404/403 per matrix, for **every** protected endpoint category.
- Refresh rotation: an old token is rejected after rotation; reuse triggers family revocation; concurrent refresh behaves as documented.
- Logout and revocation invalidate further refreshes.
- OAuth: a missing, mismatched, expired or replayed `state` is rejected.
- Verification and reset tokens are single-use and expire.
- Log-redaction test: no tokens or passwords appear in captured logs.

## Definition of done
- Phase 3 acceptance criteria are met with test evidence: unauthorized access rejected, cross-account access prevented, revocation works, OAuth replay prevented.
- The permission matrix is updated, audit events are emitted, and rate limits are applied.

## Documentation requirements
- `docs/security/`: permission matrix, token and session lifecycle, OAuth flows (login vs Meet), secret and key management, and audit event catalogue.
- An ADR for the token strategy (cookie or bearer, lifetimes) and the password hashing choice.
