# Retention, deletion and anonymisation

Sources: D-24 (only the summary and insights are kept), D-29 (retention), D-30 (account deletion), C-2 and C-4 (open, provisional defaults), ADR 0006, ARCHITECTURE.md §5.2 and §10.

Status: **Designed**. The schema carries the columns these rules need. The jobs that apply them are built in later phases (the owner is given per rule). Nothing here runs yet.

## Data classification

| Class | Tables | Sensitivity |
|---|---|---|
| Identity | `users`, `sessions`, `refresh_tokens`, `oauth_states` | Personal data. Tokens are stored only as hashes. |
| Provider credentials | `google_credentials` | Secret. Encrypted at the application level: the AES-256-GCM primitive exists since Phase 3 (`src/core/security/`); the table is first written in Phase 7 (Google Meet). |
| Birth details | `birth_charts`, `bookings.chartSnapshot` | Sensitive personal data |
| Consultation content | `transcript_segments`, `consultation_summaries`, `consultation_insights`, `reports` | Highly sensitive |
| Financial | `payments`, `payment_attempts`, `refunds`, `pack_purchases`, `credit_*`, `bookings` | Legal retention applies |
| Audit | `security_audit_logs`, `admin_actions`, `booking_status_history`, `document_access_logs` | Kept with the records they audit |
| Operational | `webhook_events`, `outbox_events`, `notification_deliveries`, `ai_processing_jobs` | Short-lived. No raw provider payloads are stored. |

## Rules

| Data | Rule | Mechanism (schema) | Job owner and phase |
|---|---|---|---|
| Merged transcript and segments | Deleted as soon as the summary succeeds. If it has not succeeded within the maximum hold, deleted anyway and the job is marked `FAILED` (`TRANSCRIPT_EXPIRED`). **The 7-day hold is provisional (C-4).** | `consultations.transcriptStatus`, `transcriptExpiresAt`, `transcriptDeletedAt`; segments cascade from the consultation row (the purge deletes the segments, not the consultation) | ai, Phase 8 |
| Summaries and insights | Kept while the account is active (D-24). Deleted within 30 days of account deletion (D-29). | `customerDeletedAt` on both tables marks the start of the 30-day window | users and ai, Phase 6 and Phase 8 |
| Birth charts | Deleted within 30 days of account deletion. The booking keeps a nullable snapshot, which is cleared during anonymisation. | `birth_charts` (Restrict from user); `bookings.chartId` is SetNull | customers, Phase 4 (deletion with the account, Phase 6) |
| Reports (PDF) | Deleted with the summaries. The object row records `deletedAt`. | `stored_objects.retentionUntil`, `deletedAt` | storage, Phase 8 |
| Booking and payment records | Kept, anonymised, for **about 8 years (provisional, C-2: confirm with an accountant)** | Restrict FKs; the user row is anonymised, never deleted | users, Phase 6; retention job Phase 10 |
| User row | On deletion: `status = DELETION_PENDING`, `deletionRequestedAt` set. Within 30 days: `googleSub`, `email`, `displayName`, `avatarUrl` and `phone` set to null, `anonymisedAt` set, `status = DELETED`. | `users_email_lowercase` CHECK allows a null email; the unique keys allow many nulls | users, Phase 6 (needs booking cancellation and refunds, D-30). Since Phase 3, any status other than `ACTIVE` is refused at login, refresh and every authenticated request. |
| Sessions, refresh tokens, Google credentials, notifications | Deleted when the account is anonymised (Cascade), and revoked or expired before that | Cascade FKs | auth, Phase 3 |
| Upcoming bookings on deletion | Cancelled under the normal refund rules (D-07, D-30). Unused credits lapse (D-30, R-PKG-5), recorded as a ledger entry, never by deleting rows. | `credit_ledger_append_only` trigger | bookings, packs, Phase 6 |
| Reviews | The author is detached (`customerId` set null) on anonymisation; the review text stays unless an admin hides it | `reviews.customerId` SetNull | reviews, Phase 9 |
| OAuth states | Deleted after expiry | `oauth_states(expiresAt)` index | auth; the clean-up job is Phase 5 (first pg-boss jobs). Until then expired rows are inert: they fail the `expiresAt` check and are single use. |
| Webhook events, outbox events, notification deliveries | Short retention, proposed 90 days after processing (FREE-TIER-CONSTRAINTS.md M-6). They hold no raw payload secrets. | `processedAt`, `dispatchedAt`, delivery status | maintenance job, Phase 10 |
| pg-boss archive | pg-boss's own retention settings; Prisma never touches its schema | pg-boss config | jobs, Phase 7 |

## Invariants that survive deletion

- No financial or consultation row is ever removed by a cascade from `users` (every such FK is `Restrict`). A test that deletes a user with a booking must fail with SQLSTATE 23503 (see `test/database/integrity.test.js`).
- The credit ledger is append-only (trigger). Lapsed credits are a negative ledger entry.
- Backups contain personal data and follow the same retention window (ARCHITECTURE.md §10.2; runbook in Phase 10).

## Open items

- **C-2:** how long anonymised payment and booking records are kept. 8 years is a provisional default; an accountant must confirm it.
- **C-4:** the maximum transcript hold. 7 days is a provisional default.
- DPDP Act compliance (NFR-8) needs professional review before production.
