# Index rationale

Every secondary index below exists for a query that the architecture or the business workflows already specify. Unique keys that also serve as lookups are listed with their query. PostgreSQL creates primary-key indexes automatically; they are not repeated here.

Status: **Designed**. The `EXPLAIN (ANALYZE, BUFFERS)` check on realistic data is planned for Phase 10 (database performance optimisation), once real query code exists. At the expected volume (CAPACITY-REQUIREMENTS.md: about 3 sessions a day, under 0.15 GB a year), most of these tables fit in a few pages, so the indexes mainly guard the hot paths and the background sweepers.

Rule: an index is added only together with the query that needs it, and an index that no query uses is removed (postgres-prisma-engineering skill, rule 14).

## Identity and sessions (owner: users, auth)

| Index | Query |
|---|---|
| `users.googleSub` unique | Google sign-in: `WHERE "googleSub" = $1` |
| `users.email` unique | Role allow-list match and duplicate prevention: `WHERE email = lower($1)` |
| `users(role)` | Admin user list filtered by role |
| `oauth_states.stateHash` unique | OAuth callback: `WHERE "stateHash" = $1` |
| `oauth_states(expiresAt)` | Cleanup: `DELETE … WHERE "expiresAt" < now()` |
| `sessions(userId, revokedAt)` | Active sessions of a user (`"revokedAt" IS NULL`), and revoking all of them on sign-out everywhere or on suspension |
| `refresh_tokens.tokenHash` unique | Refresh: `WHERE "tokenHash" = $1` (reuse detection) |
| `refresh_tokens(sessionId)` | Revoke the token family of a session |
| `google_credentials.userId` unique | One credential per user; Meet creation loads it by user |
| `security_audit_logs(userId, createdAt)` | Security history of one user, newest first |
| `security_audit_logs(event, createdAt)` | Admin view of one event type over time, for example token reuse |

## Charts and availability (owner: customers, availability)

| Index | Query |
|---|---|
| `birth_charts(customerId)` | A customer's charts (D-15) |
| `admin_configs.version` unique | Load the active config version, and the version a booking references |
| `slot_blocks(blockDate)` | Slot computation: blocks between day +2 and day +30 (D-18) |
| `slot_blocks_active_day_key` / `slot_blocks_active_slot_key` (partial unique) | Prevent duplicate active blocks for a day or a slot |

## Bookings (owner: bookings)

| Index | Query |
|---|---|
| `bookings(customerId, startsAt DESC)` | "My bookings", newest first |
| `bookings(status, holdExpiresAt)` | Hold-expiry sweeper: `WHERE status = 'PENDING_PAYMENT' AND "holdExpiresAt" < now()` (D-20) |
| `bookings(status, endsAt)` | Completion and no-show jobs: `CONFIRMED` or `AWAITING_COMPLETION` bookings whose slot has ended (D-27) |
| `bookings(startsAt)` | Slot computation and the astrologer agenda: bookings in a date window |
| `booking_no_overlap` (GiST exclusion) | Enforces one active booking per time range; also serves overlap probes (`&&`) |
| `booking_status_history(bookingId, createdAt)` | Timeline of one booking |

### Phase 5 query notes

Phase 5 wrote the booking queries; it added no index and no migration. How each query maps onto the indexes above:

| Query (src/modules/bookings) | Index used |
|---|---|
| Hold sweep: `status = 'PENDING_PAYMENT' AND "holdExpiresAt" <= now` | `bookings(status, holdExpiresAt)` |
| Proposal sweep: `status = 'CONFIRMED' AND "proposalExpiresAt" <= now` | `bookings(status, holdExpiresAt)` on its leading column only; at about 3 sessions a day the `CONFIRMED` set is a handful of rows. Add `(status, proposalExpiresAt)` in Phase 10 if `EXPLAIN` shows a need. |
| Active-hold check on reserve: `"customerId" = $1 AND status = 'PENDING_PAYMENT'` | `bookings(customerId, startsAt DESC)` on its leading column |
| Customer list: `"customerId" = $1 [AND status = $2] ORDER BY "startsAt" DESC, id DESC` with a keyset cursor | `bookings(customerId, startsAt DESC)` |
| Astrologer and admin lists: `[status = $1] ORDER BY "startsAt" DESC, id DESC` with a keyset cursor | `bookings(startsAt)` (scanned backwards) |
| Occupancy for slot listing: active bookings whose `startsAt` or `proposedStartsAt` falls in the window | `bookings(startsAt)` for the first arm; the proposed arm is a small filter |
| Overlap on insert and reschedule | `booking_no_overlap` |

## Payments, refunds, credits (owner: payments, refunds, packs)

| Index | Query |
|---|---|
| `payments.bookingId` / `payments.packPurchaseId` unique | One payment per booking or pack purchase; lookups by parent |
| `payments.razorpayOrderId` / `payments.razorpayPaymentId` unique | Webhook and verification lookups by provider ID; idempotency |
| `payments(status, createdAt)` | Reconciliation job: payments still `CREATED` after N minutes |
| `payments(customerId, createdAt)` | A customer's payment history |
| `payment_attempts(paymentId)` | Attempts of one payment |
| `webhook_events(provider, eventId)` unique | Webhook deduplication (idempotency) |
| `webhook_events(processedAt)` | Unprocessed-event retry, and retention cleanup |
| `refunds.idempotencyKey` / `refunds.razorpayRefundId` unique | Idempotent refund creation; refund webhook lookups |
| `refunds(paymentId)` | `refunds_total_guard` sums the refunds of one payment |
| `refunds(status, updatedAt)` | Refund recovery job: refunds stuck in `PENDING` or `PROCESSING` |
| `pack_purchases(customerId, createdAt)` | A customer's pack purchases |
| `credit_ledger_entries(customerId, createdAt)` | A customer's credit history |
| `credit_ledger_one_*` (partial unique) | Exactly one grant per purchase, and one use and one return per booking |
| `outbox_events(status, availableAt)` | Outbox relay: `WHERE status = 'PENDING' AND "availableAt" <= now()` |
| `outbox_events(aggregateType, aggregateId)` | Debugging and admin view of the events of one booking or payment |

## Consultation and AI (owner: consultations, ai)

| Index | Query |
|---|---|
| `consultations.bookingId` unique | One consultation per booking |
| `consultations(transcriptStatus, transcriptExpiresAt)` | Transcript purge job (D-24, C-4) |
| `consent_records(bookingId, userId, scope)` unique and `consent_owner_agreement_key` | One consent per scope per booking, and one standing agreement per user |
| `consent_records(userId)` | Consent check before recording or AI processing |
| `transcript_segments(consultationId, speakerRole, sequence)` unique | Idempotent segment upload; ordered merge |
| `ai_processing_jobs(consultationId)` | Jobs of one consultation |
| `ai_processing_jobs(status, nextAttemptAt)` | Retry scheduler |
| `consultation_summaries(customerId, createdAt)` / `consultation_insights(customerId, createdAt)` | Customer timeline and astrologer context |
| `consultation_summaries(consultationId)` | Summary of one consultation |
| `reports(consultationId, version)` unique | Report versioning (D-26) |
| `reports.pdfObjectId` unique | One report per PDF object |
| `reports.attachmentObjectId` unique | One report per attachment object |
| `services(active)` | `GET /services`: `WHERE active = true ORDER BY pricePaise, name` |

## Files, reviews, notifications, admin (owner: storage, reviews, notifications, admin)

| Index | Query |
|---|---|
| `stored_objects(bucket, objectKey)` unique | One row per stored object |
| `stored_objects(uploadStatus, retentionUntil)` | Retention and abandoned-upload cleanup |
| `document_access_logs(objectId, createdAt)` | Access history of one document |
| `reviews.bookingId` unique | One review per completed booking (D-28) |
| `reviews(hiddenAt, createdAt)` | Public list of visible reviews, newest first |
| `review_reports(reviewId, reporterId)` unique | One report per reviewer per review |
| `notifications(userId, createdAt DESC)` | In-app notification list |
| `notification_deliveries.idempotencyKey` unique | Idempotent sending (no duplicate emails) |
| `notification_deliveries(status, nextAttemptAt)` | Delivery retry worker |
| `admin_actions(targetType, targetId)` | Audit trail of one entity |
| `admin_actions(createdAt)` | Admin audit log, newest first |
| `services(active)` | `GET /services`: active services, cheapest first (ADR 0016) |

## Foreign keys without their own index

PostgreSQL does not index FK columns automatically. FKs that are never used in a WHERE or JOIN, and whose parent row is never deleted (all are `Restrict` on rows that are only anonymised), are left unindexed on purpose. Examples: `bookings.chartId`, `bookings.configVersion`, `bookings.proposedById`, `slot_blocks.createdById`, `booking_status_history.actorId`, `credit_ledger_entries.actorId`, `reviews.hiddenById`, `bookings.serviceId`. Add an index when a query starts filtering on one of them.
