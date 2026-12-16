# 0012 — AI pipeline via maintenance tick and Gemini adapter

- Status: Accepted (2026-12-16)
- Context: Phase 8 needs post-session summarization. There is no worker process (ADR 0002), and the deployment must stay free-tier.
- Decision:
  - Transcript merging, AI jobs and transcript expiry run inside `POST /internal/maintenance/run`, at most 5 jobs per tick.
  - The provider is Google Gemini, called over plain `fetch` (no SDK dependency) through `integrations/gemini`. It is optional: with no key, jobs stay QUEUED and report NOT_CONFIGURED.
  - Jobs are claimed with guarded updates. The AI call happens outside any transaction.
  - Quota errors move the job to WAITING_QUOTA for 6 hours without spending an attempt. Other errors get 3 attempts.
  - Output is validated with zod. Nothing is stored on invalid output.
  - The transcript is redacted (names, emails, phone numbers, links) before sending, and deleted after success or after 7 days.
  - Insights carry provenance: provider, model, prompt version and processing version.
- Consequences: Throughput is bounded by the cron frequency, which is enough for MVP volume. Moving to pg-boss later only replaces the trigger.
