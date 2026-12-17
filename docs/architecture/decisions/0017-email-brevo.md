# ADR 0017 — Transactional email via Brevo

Status: Accepted (2026-12-17)

## Context
The notifications module (Phase 9) already queues email deliveries in the database and sends them through a delivery worker, but no mail provider was wired in, so email deliveries were skipped (`mailer not configured`). The owner chose Brevo, whose free tier allows 300 emails a day.

## Decision
- Adapter `src/integrations/brevo/client.js` calls `POST https://api.brevo.com/v3/smtp/email` using the built-in `fetch`. No SDK or new npm dependency. It has an 8 s timeout and implements the existing mailer interface `send({ to, subject, text }) -> { id }`.
- Errors are normalised. 429 and 402 raise `EmailQuotaError` (`quota = true`), so the delivery becomes `DEFERRED_QUOTA` and is retried later. Network errors, timeouts and 5xx are retryable `EmailSendError`s. Other 4xx are permanent. Error messages never contain the API key, the recipient address or the provider's response body.
- Optional env vars `EMAIL_PROVIDER` (only `brevo`), `EMAIL_API_KEY` and `EMAIL_FROM`. If a provider is set, the other two are required. If none is set, email stays off, as before.
- `createApp` builds the mailer from config unless a test injects one. Sending still happens only in the notifications delivery worker, outside any database transaction. Idempotency and the 5-attempt limit come from the existing delivery rows.

## Consequences
- Email works on the free tier with no new dependency. The daily quota is handled as a deferral, not a failure.
- To switch provider later, add a new adapter with the same interface and a new `EMAIL_PROVIDER` value.
- The sender domain must be verified in Brevo before production use (an ops step, not code).
