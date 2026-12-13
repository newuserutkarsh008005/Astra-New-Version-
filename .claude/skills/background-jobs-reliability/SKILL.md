---
name: background-jobs-reliability
description: pg-boss background job rules for ASTRA. Use when defining queues, job handlers, schedules/cron, retries, backoff, timeouts, dead-letter handling, the worker process, outbox relays, reservation-expiry or reconciliation jobs, or when diagnosing stuck, duplicated or failed jobs.
---

# Background Jobs Reliability (ASTRA)

## Purpose and activation
pg-boss on PostgreSQL is the only job system (§3.3, §7). No Redis or other brokers. Activate for anything under `src/jobs/`, the worker entry point, or any code that enqueues work.

Reference: ARCHITECTURE.md §7, §7.1, §11.4, §13.2.

## ASTRA-specific rules
1. **At-least-once delivery is assumed.** Every handler must be idempotent: running it twice gives the same final state and no duplicate external effect.
2. Queue names follow §7 (`booking`, `payments`, `meetings`, `recordings`, `transcription`, `ai-processing`, `reports`, `notifications`, `maintenance`) or a documented refinement such as `payments.reconcile`. Create queues only when their module exists.
3. **Separate long AI and transcription jobs from short business jobs.** Use different queues, concurrency and timeouts, so a slow transcription cannot starve reservation expiry or payment reconciliation.
4. Every job definition declares: a payload schema (IDs only, no secrets or large blobs), retry limit, backoff, expiration or timeout, singleton or dedupe key where relevant, and what happens after the final failure.
5. **No in-memory timers for durable work** (§7.1). Delays use pg-boss `startAfter`. Recurring work uses pg-boss schedules.
6. The **worker runs as its own process**, deployable separately from the API (§7). The API may enqueue but should not run heavy handlers.
7. pg-boss owns its database schema. Do not touch it with Prisma migrations. Pin the pg-boss version and verify option names (retry, expiry, dead-letter and queue-creation APIs differ between major versions).
8. External calls happen in the handler, **outside** database transactions: load state → call provider → persist result in a short transaction with a guarded update.

## Workflow
1. Define the job in `src/jobs/definitions/` (name, payload schema, options) and register it in `src/jobs/registry.js`.
2. Write the handler in the owning module's service layer. `src/jobs/workers/` only wires queues to handlers.
3. Choose the idempotency mechanism (below) and the failure policy.
4. Enqueue transactionally relevant jobs through the outbox (see `booking-payment-reliability`), or with a pg-boss call that is proven to participate in the same transaction. Otherwise a crash between commit and enqueue loses the job.
5. Add metrics and logs: job ID, queue, attempt, duration, outcome.
6. Test duplicate delivery, retry, timeout and final-failure paths.

## Design patterns
- **Idempotency options**, in order of preference:
  1. A guarded state transition (`UPDATE … WHERE status = 'PENDING'`). A zero-row update means already done, so exit successfully.
  2. A unique "effect" record (for example `NotificationDelivery(notificationId, channel)` unique) inserted before or with the side effect.
  3. A provider idempotency key derived from the domain ID (refund, order, meeting creation).
  4. A singleton key on enqueue to avoid duplicate *scheduling*. This is not a substitute for handler idempotency.
- **Retry classification:** adapters throw typed errors. Retryable errors (timeouts, 429, 5xx) are rethrown for pg-boss retry with exponential backoff. Permanent errors (validation, 4xx business errors) are recorded as failed and not retried. **Unknown-outcome** errors trigger reconciliation, not a blind retry.
- **Final failure:** a dead-letter queue or a `failed` domain status with `lastError`, visible to admins, plus a documented manual recovery action (§7.1).
- **Sweepers:** periodic maintenance jobs re-enqueue work stuck in intermediate states (expired reservations, outbox rows, recordings pending ingestion). This keeps recovery from depending on a single enqueue having succeeded.
- **Graceful shutdown:** on SIGTERM, stop fetching, let in-flight jobs finish within the timeout, then stop pg-boss and Prisma.

## Common mistakes to avoid
- Assuming a job runs exactly once.
- Putting large payloads (transcripts, audio) in job data. Pass IDs and object keys.
- Unbounded retries, or retrying permanent errors.
- One shared queue and concurrency for AI and booking work.
- Holding a DB transaction open across a provider call in a handler.
- Running the worker inside a free-tier web service that sleeps, then assuming schedules fire (see `free-tier-deployment-ops`).
- Swallowing errors so pg-boss marks a failed job as completed.

## Security considerations
- Job payloads are stored in the database: no tokens, secrets or sensitive free text.
- Handlers re-load data and re-check authorization-relevant state (for example consent, or ownership of the consultation). They never trust stale payload data.
- Logs carry IDs, not personal content.

## Testing requirements
- Invoke each handler twice with the same payload → one effect.
- Retryable failure → retried with backoff. Permanent failure → no retry, recorded.
- Final failure lands in the dead-letter queue or failed status, and the manual retry path works.
- Crash simulation: state committed but job missing → the sweeper or outbox recovers it.
- An integration test with a real pg-boss instance against the test database for at least one queue per category.

## Definition of done
- The job is registered, with options documented. Idempotency and duplicate-delivery are proven by executed tests. Failure handling and the manual recovery path exist. Queue depth and failures are observable.

## Documentation requirements
- `docs/architecture/jobs.md`: queue catalogue (name, owner module, payload, retries, backoff, timeout, concurrency, schedule, idempotency mechanism, dead-letter or recovery procedure). Update it whenever a job is added or changed.
