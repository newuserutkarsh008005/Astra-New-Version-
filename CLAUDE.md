# ASTRA Backend — Development Rules

`ARCHITECTURE.md` is the authoritative architecture, decision and roadmap reference. Read the relevant sections before any change. These rules are permanent; the details live there, not here.

**Current phase:** Phase 10 — see ARCHITECTURE.md §15 (Phase 9 complete 2026-12-17, see docs/requirements/PHASE-9-COMPLETION.md; Phase 8 complete 2026-12-16, see docs/requirements/PHASE-8-COMPLETION.md; Phase 7 complete 2026-12-16, see docs/requirements/PHASE-7-COMPLETION.md; Phase 0 complete 2026-12-13, see docs/requirements/PHASE-0-COMPLETION.md; Phase 1 complete 2026-12-13, see docs/requirements/PHASE-1-COMPLETION.md; Phase 2 complete 2026-12-14, see docs/requirements/PHASE-2-COMPLETION.md; Phase 3 complete 2026-12-14, see docs/requirements/PHASE-3-COMPLETION.md; Phase 4 complete 2026-12-14, see docs/requirements/PHASE-4-COMPLETION.md; Phase 5 complete 2026-12-14, see docs/requirements/PHASE-5-COMPLETION.md; Phase 6 complete 2026-12-16, see docs/requirements/PHASE-6-COMPLETION.md). Update this line only when a phase's acceptance criteria (ARCHITECTURE.md §15) are met and recorded.

## Scope
- Backend only. Never implement frontend, UI, mobile or frontend deployment work.
- This is a separate backend repository built from scratch.
- The previous ASTRA project (`../astra_backend/`) is reference-only. Never modify, delete, import from or depend on it at runtime. Verify its behaviour before reusing any idea; never copy its Prisma schema blindly.

## Stack (fixed unless changed by an approved ADR)
- Node.js, Express.js, JavaScript ES Modules (`import`/`export`, no TypeScript, no CommonJS).
- PostgreSQL, Prisma (schema + migrations), pg-boss (background jobs).
- Modular monolith. No Redis, Kafka, Kubernetes, Elasticsearch or microservices without an approved decision in `docs/architecture/decisions/`.
- Free-tier deployment only. No paid hosting, database, queue or monitoring dependencies.

## Working rules
- Complete one phase at a time. Do not start a later phase until the current phase's acceptance criteria are satisfied.
- Inspect existing code, schema and docs before modifying anything. Do not duplicate existing functionality or Prisma models: extend or reuse what exists.
- Preserve working functionality. Do not refactor unrelated code.
- Create files and folders only when the current phase needs them.
- Do not add npm dependencies without stating why they are needed and checking that nothing already in the project covers it.

## Correctness and security
- Validate all environment variables at startup and fail fast (`src/config/env.js`).
- Never expose secrets in code, logs, errors, test fixtures or commits. `.env` files are never committed.
- Use database transactions, backed by database constraints, for critical business invariants (booking, payment, refund, commission).
- Payment webhooks and background jobs must be idempotent.
- Never make long or external API calls inside a database transaction.

## Verification and documentation
- Add tests for every new piece of business logic.
- Never claim tests passed unless they were run in this session. Report the actual command and result. Use the status labels in ARCHITECTURE.md §18.
- When an architecture or implementation decision changes, update ARCHITECTURE.md or the relevant `docs/` file and add an ADR (§19).
- If an instruction conflicts with ARCHITECTURE.md, follow ARCHITECTURE.md and report the conflict.

## Project skills
Domain guidance lives in `.claude/skills/`: backend-architecture, express-api-engineering, postgres-prisma-engineering, authentication-security, booking-payment-reliability, background-jobs-reliability, ai-pipeline-engineering, backend-testing-quality, free-tier-deployment-ops.
