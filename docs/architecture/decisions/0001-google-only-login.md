# 0001 — Google sign-in as the only login method

- **Status:** Accepted on 2026-12-13 under authority the project owner delegated in chat ("giving you full authority"). Marked for the owner's re-review; reopen with a new ADR if they disagree.
- **Date:** 2026-12-13
- **Decision owner:** Project owner (decision D-04 in docs/requirements/REQUIREMENTS.md)

## Context

ARCHITECTURE.md §6.1 lists the following authentication methods:
- email-based authentication;
- Google OAuth;
- secure password storage "if password login is enabled";
- account recovery.

§5 lists `PasswordResetToken` and `EmailVerificationToken` among the models.

The project owner decided that every role signs in with Google only: customers, astrologers and admins (D-04). This conflicts with the email-based authentication and account recovery described in §6.1. ARCHITECTURE.md wins over instructions, so the conflict needs this record.

## Considered alternatives

1. **Google only (selected).**
2. **Google plus email and password.** This needs:
   - password hashing;
   - reset and verification flows;
   - email sending, which is constrained by the free tier (FREE-TIER-CONSTRAINTS.md §5);
   - brute-force protection.
3. **Google plus a passwordless email link.** This needs email delivery on every login, which is limited by the free email caps.

## Selected approach

- Login uses only the Google OpenID Connect authorization-code flow with PKCE. The `state` and `nonce` values are stored server-side (`OAuthState`).
- An account is identified by Google's stable `sub` claim, not by the email address. A login is accepted only when `email_verified` is true.
- Sessions use the platform's own short-lived access token plus a rotating refresh token, stored hashed (`Session`, `RefreshToken`). Google tokens are not used as API tokens.
- Admins are not created by sign-up. An admin role is granted only to pre-approved Google accounts, either by seeding or through an admin action with an audit log entry.
- Login is separate from Google Meet authorization (§8.2). Meet scopes are requested only when needed, by the module that needs them.
- `PasswordResetToken` and `EmailVerificationToken` are **not** created.

## Reasons

- The attack surface is smaller: no password storage, no reset tokens and no credential-stuffing target.
- Email verification and recovery are handled by Google.
- Login does not use any of the email quota.
- Less to build and test in Phase 2.

## Consequences

- **Users without a Google account cannot sign up.** In India most Android users have one, but not every user does. This is accepted as a product limitation.
- **Account recovery depends on Google.** If a user loses access to their Google account, an admin must re-link the ASTRA account to a new Google identity. That procedure needs:
  - manual identity checks;
  - an audit log entry;
  - revocation of every session.
  It must be documented in Phase 2.
- **An outage at Google blocks new logins.** Existing sessions keep working until their refresh tokens expire.
- **A change of email at Google** does not break the account, because accounts are keyed by `sub`. The stored email is refreshed on login.
- **ARCHITECTURE.md changes needed when this record is accepted:**
  - §6.1: remove "email-based authentication" and password storage, and describe account recovery as "admin-assisted re-link".
  - §5: remove `PasswordResetToken` and `EmailVerificationToken`.
  - §15 Phase 2: remove password handling.

## Revisit conditions

- A significant share of prospective users (for example, more than 5 % of sign-up attempts in analytics or support requests) cannot or will not use Google.
- A business requirement calls for phone or OTP login. That would also need a paid SMS provider, which conflicts with the free-tier rule.
- Google changes its OAuth terms or quotas in a way that affects ASTRA.
