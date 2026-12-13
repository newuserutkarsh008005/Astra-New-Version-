# Secret and key management

All secrets are read only through `src/config/env.js`, which validates them at startup and stops the process if any is missing or malformed. Modules never read `process.env`. `.env` files are never committed (`.gitignore`); `.env.example` lists names only.

## Application secrets

| Variable | Used for | Format (validated) | Effect of rotating it |
|---|---|---|---|
| `JWT_ACCESS_SECRET` | HMAC key for HS256 access tokens | ≥ 32 characters; must differ from `JWT_REFRESH_SECRET` | Every access token fails at once; clients refresh and get a new one. No sessions are lost. |
| `JWT_REFRESH_SECRET` | HMAC key for stored hashes: refresh tokens, OAuth state, nonce and binding | ≥ 32 characters | Every refresh token and every pending OAuth state stops matching: **all users must sign in again**. Use only after a suspected leak. |
| `TOKEN_ENCRYPTION_KEY` | AES-256-GCM key for data encrypted at rest: PKCE verifiers now, Google Calendar refresh tokens later (`google_credentials`) | 32 bytes, base64 | See below: needs a planned re-encryption, not a simple swap. |
| `GOOGLE_CLIENT_SECRET` | Code exchange with Google | Required in production | Rotate in Google Cloud Console, update the env value, restart. In-flight logins fail and are retried by the user. |
| `DATABASE_URL`, `DIRECT_URL` | PostgreSQL | URL | Change the password at the provider, update both values, restart web (and, later, worker). |

Payment, AI, storage and email keys are added by their phases and follow the same rules.

### Generating values

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"   # JWT secrets
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"      # TOKEN_ENCRYPTION_KEY
```

Use different values per environment (development, test, production). Never reuse a development value in production.

### Rotating `TOKEN_ENCRYPTION_KEY`

Ciphertext is an envelope `v1.<iv>.<tag>.<ciphertext>` (`src/core/security/crypto.js`) bound to a purpose string (AAD), so a value cannot be moved between columns. Rotation plan (**Planned**, needed before the first Google Calendar credential is stored in Phase 7):

1. Add `TOKEN_ENCRYPTION_KEY_PREVIOUS` and a `v2` envelope; decrypt accepts `v1` (old key) and `v2` (new key), encrypt writes `v2`.
2. A one-off job re-encrypts stored values in batches.
3. When no `v1` rows remain, remove the old key.

Today only PKCE verifiers use this key, and they live at most 10 minutes. Replacing the key now only fails logins that are in progress.

## Where secrets live

| Environment | Store |
|---|---|
| Local development | `.env` (gitignored), on the developer's machine only |
| Tests | Random values generated per run by `test/helpers.js`; never real keys |
| Production | The hosting provider's environment settings (Render, ADR 0002), entered by the owner |
| CI | Repository secrets, only when a job needs them |

## Rules

- Never log a secret, token, authorization header, OAuth code, state or binding value. The logger redacts `authorization`, `cookie` and token fields (`src/config/logger.js`); database errors are reduced to the error name, SQL state, constraint name and Prisma error code before logging, because raw messages can contain row values (`src/core/middleware/error-handler.js`).
- Never put secrets in error messages, test fixtures or commits.
- On a suspected leak: rotate the secret, revoke sessions if it was `JWT_REFRESH_SECRET` (the rotation does this), review `security_audit_logs`, and record the incident.
- The database user for the app has no superuser rights.
