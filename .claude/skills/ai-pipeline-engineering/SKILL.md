---
name: ai-pipeline-engineering
description: Rules for ASTRA's recording ingestion, transcription, AI summarization/extraction and consultation-intelligence pipeline. Use when building or changing transcription or AI provider adapters, AI/transcription jobs, processing versions, insight provenance, customer timeline/context, consent checks, or AI usage and cost tracking.
---

# AI Pipeline Engineering (ASTRA)

## Purpose and activation
Consultation Intelligence is ASTRA's differentiator (§1). The pipeline must be asynchronous, recoverable, versioned, traceable and strictly isolated per customer. Activate for Phase 7 (recording ingestion) and Phase 8 work, and for any code in `modules/recordings`, `transcription`, `ai-processing`, `consultation-intelligence`, or `integrations/ai-providers` and `integrations/transcription-providers`.

Reference: ARCHITECTURE.md §5.3F–G, §6.4–6.5, §8.3–8.4, §10.3, Phase 8.

## ASTRA-specific rules

### Asynchronous processing
1. No transcription or LLM call runs inside a customer-facing API request (§6.5). APIs create or request processing and return a status. Workers do the work on dedicated long-running queues (see `background-jobs-reliability`).
2. Pipeline stages are separate jobs with persisted status: ingestion → audio validation → transcription → transcript quality check → summarization → structured extraction → insights → customer context update → report. Each stage reads the previous stage's **persisted** output, so it can be re-run in isolation.

### Provider adapters
3. Business modules call adapter interfaces (for example `transcribe({ objectKey, language })`, `generate({ task, input, schema })`). Vendor SDKs, prompts' wire formats and response parsing stay in `integrations/`. Adapters return normalized results, usage, and typed errors (retryable, permanent, content-rejected).
4. Adding a provider must not change business modules. Choosing or changing a provider is an ADR including data-handling terms (§10.3 "provider data-sharing review") and cost.

### Retry and failure recovery
5. Every attempt is recorded (`ProcessingAttempt`: stage, provider, model, startedAt, finishedAt, status, error class, retry count). Retries use bounded attempts with backoff. Permanent failures stop and surface for admin action.
6. Failed or partial processing **never corrupts a completed consultation** or overwrites an existing good result (Phase 8 acceptance). Writes are "create new result, then switch current pointer" in a short transaction.
7. Validate LLM structured output against a schema. Invalid output counts as a failed attempt, not a stored result.

### Processing versions
8. Every result stores `pipelineVersion`, `promptVersion` (or template ID plus hash), `provider`, `model` and the input reference. Re-processing with a new version creates a new result row. Old results are retained per the retention policy, never mutated in place.
9. Idempotency key per stage: `(consultationId or sourceId, stage, processingVersion)` with a unique constraint, so duplicate jobs do not create duplicate results.

### Source provenance
10. Every insight, timeline event and context entry links to its sources (`InsightSource`: consultation, transcript, segment range or timestamps, result ID). An insight without provenance must not be stored (Phase 8 acceptance).
11. Distinguish **AI-generated** content from **customer-provided or verified** facts in the schema (for example a `sourceType` / `verification` field), and in API responses (§6.5).

### Customer data isolation
12. Context assembly for any AI call includes only data belonging to **the same customer** and authorized for that purpose. Every query is scoped by `customerId`. There are no cross-customer embeddings, caches or prompt examples built from real customer data.
13. Check consent (`ConsultationConsent`) before ingestion and transcription, and re-check it in the worker at execution time. Withdrawal of consent or deletion stops pending stages and triggers deletion per policy.
14. Send providers only the minimum data needed. Record which provider received which data class.

### AI usage and cost tracking
15. Record `AIModelUsage` per call: provider, model, stage, input and output tokens or audio seconds, estimated cost, currency, pricing-table version and consultation ID. Pricing comes from config, not hard-coded per call site.
16. Support budget guards (for example a per-day or per-consultation cap from env) that pause the queue rather than fail silently. Remember that AI and transcription costs are separate from free-tier hosting (§11.5).

## Workflow
1. Define the stage: input reference, output model, schema, version fields, idempotency key and failure classes.
2. Implement or extend the adapter, with recorded fixture responses for tests.
3. Implement the stage handler: load the input → check consent and state → call the adapter (outside a transaction) → validate → persist the result, provenance, usage and attempt in a short transaction → enqueue the next stage via outbox or guarded enqueue.
4. Add admin-visible status and a manual "reprocess stage X with version Y" path.
5. Test the success, retry, permanent failure, duplicate delivery, invalid output and isolation cases.

## Design patterns
- Stage state machine per consultation (`PENDING → RUNNING → SUCCEEDED | FAILED | SKIPPED`), with guarded transitions.
- Content-addressed inputs: audio checksum and transcript hash, so identical input plus version is detected as already processed.
- Chunking long audio or transcripts inside the adapter or stage, with chunk-level results aggregated deterministically.
- Prompt templates versioned in the repository. Their hash is stored with results.

## Common mistakes to avoid
- Calling the LLM from a controller "just for a quick summary".
- Overwriting the previous summary on reprocess.
- Storing insights without source links, or mixing AI inferences with verified facts.
- Building customer context with a query missing the `customerId` filter.
- Logging transcripts or prompts with personal content.
- Storing audio or full transcripts in job payloads.
- Assuming a provider's free tier or limits without checking current terms.

## Security considerations
- Transcripts, summaries and insights are sensitive. Access follows the permission matrix (customer owner, assigned astrologer as allowed, audited admin).
- Recordings live in private object storage. Access uses short-lived signed URLs, and access is logged (§10.2).
- Provider API keys only in env. Provider-side retention and training-use settings are reviewed and documented.
- Deletion requests cascade to transcripts, results, insights, usage-linked content (keep only non-personal cost records) and stored objects.

## Testing requirements
- Adapter contract tests using recorded fixtures (no live provider calls in CI).
- A duplicate job for the same stage and version → one result.
- A retryable error retries. A permanent error stops. Invalid structured output is rejected.
- Reprocessing with a new version keeps the old result and switches the current pointer.
- **Isolation test:** context for customer A never contains customer B data, even with interleaved jobs.
- Provenance test: every stored insight has at least one valid source.
- Consent withdrawn → pending stages do not run.
- Usage rows are written for each provider call.

## Definition of done
- Phase 8 acceptance criteria are met with executed tests: jobs recoverable, provenance on every insight, histories isolated, versions tracked, and failures do not corrupt completed consultations.

## Documentation requirements
- `docs/architecture/ai-pipeline.md`: stages, versions, provider adapters, prompts and versioning, failure handling, cost model and budget guards, data flows to each provider, and retention and deletion rules. ADRs for provider selection.
