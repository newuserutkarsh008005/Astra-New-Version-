---
name: free-tier-deployment-ops
description: Free-tier-only deployment and operations rules for ASTRA. Use when evaluating or choosing hosting, database, storage, monitoring or CI providers, writing Docker/CI config, configuring environments and secrets, planning worker hosting, backups/restore, logging, monitoring, health checks, or production-readiness and runbook documentation.
---

# Free-Tier Deployment and Operations (ASTRA)

## Purpose and activation
All infrastructure must be free tier (§11). Free tiers change often and have hard limits, so every provider claim must be verified, not assumed. Activate for any provider selection, Docker, CI/CD, environment and secret setup, backup, monitoring or deployment task (mainly Phase 0 constraints and Phase 10).

**Do not deploy anything unless the user explicitly asks for a deployment in the current conversation.**

Reference: ARCHITECTURE.md §11, §13, Phase 10.

## ASTRA-specific rules
1. **Free tier only.** No paid VPS, paid database plan, paid managed queue, paid monitoring or other paid infrastructure as a deployment dependency (§11). If a requirement cannot be met for free, report it as BLOCKED with options. Do not silently pick a paid plan.
2. **Verify actual limits from the provider's current official documentation or pricing page at decision time.** Record the source URL and the date checked. Never rely on memory or old blog posts for limits.
3. **Never assume** a free tier provides:
   - **Persistent workers** (many free web services sleep on inactivity, and background-worker service types may be paid only).
   - **Reliable scheduled execution** (a sleeping instance does not run pg-boss schedules).
   - **Reliable backups or point-in-time recovery.**
   - **Production uptime or SLA.**
   - Sufficient **database connections** for API + worker + pg-boss + migrations.
   - Allowed **commercial use**.
   Each must be confirmed for the specific provider and plan, or the gap documented with a mitigation.
4. Candidates in §11.1 (Render, Koyeb, Neon, Supabase, Cloudinary or S3-compatible, Sentry, GitHub Actions) are **candidates only**. Evaluate each against the 10 criteria in §11.3.
5. A free deployment must never be described as high-availability or production-grade unless demonstrated (§11.2).
6. Third-party usage costs (AI, transcription, Razorpay fees, email, storage, egress) are separate from hosting and must be documented (§11.5).

## Workflow
1. For each need (API host, worker host, PostgreSQL, object storage, error tracking, logs, CI), list candidates and fill the §11.3 criteria table with **verified** values and source links.
2. Design the worker strategy explicitly. If the API host sleeps or cannot run a persistent worker, evaluate a separate free worker host, or document exactly which jobs are delayed while asleep and how sweepers catch up. Do not rely on a sleeping web service for durable jobs (§11.4).
3. Size the connection budget: API pool + worker pool + pg-boss pool + headroom for migrations ≤ the provider's connection limit. Use the provider's pooler for app traffic and a direct URL for migrations if required. Verify pg-boss compatibility with the pooler mode.
4. Containerize with Docker: a small Node LTS base, non-root user, production deps only, `HEALTHCHECK` against `/health`, the same image for API and worker with different commands.
5. CI on GitHub Actions: install, lint, migrate on a clean Postgres service container, run tests. Respect free-minute limits. Do not deploy from CI until the user approves.
6. Backups: if the database free tier lacks adequate backups, implement an application-managed `pg_dump` export to free storage, encrypted, with retention. **A backup counts only after a restore test succeeds** (§13.3). Define RPO and RTO honestly for free tier.
7. Monitoring: `/health` for liveness, `/ready` for the DB and dependencies, Sentry (or an alternative) within its event quota, structured Pino logs, and queue depth plus failed-job counts. Know each tool's quota and retention.
8. Write runbooks: deploy, roll back, rotate secrets, restore a backup, drain or recover queues, handle quota exhaustion, handle provider suspension.

## Design patterns
- One image, two process roles (api and worker) selected by the start command.
- Migrations as an explicit release step (`prisma migrate deploy`), never on every app boot in multiple instances at once.
- Graceful shutdown on SIGTERM for both roles.
- Environment parity: `.env.example` lists every variable with a description and no real values. Startup validation enforces it.
- Quota alarms where the provider offers them, plus a documented manual check.

## Common mistakes to avoid
- Putting the worker in the same sleeping free web service and assuming expiry and reconciliation jobs run on time.
- Exhausting free-tier DB connections with default pool sizes in several processes.
- Treating the provider's "daily backup" marketing line as a tested recovery plan.
- Large recordings exceeding free storage or bandwidth quotas without monitoring.
- Committing `.env`, service-account JSON or keys. Printing secrets in CI logs.
- Running `prisma migrate dev` or `db push` against a deployed database.
- Calling a free deployment "production-ready" without the Phase 10 evidence.

## Security considerations
- Secrets only in the provider's secret or env store and GitHub encrypted secrets. Least-privilege database users. Private storage buckets with signed URLs. TLS everywhere (provider TLS or Nginx where needed).
- Backups contain personal data: encrypt them, restrict access, apply retention.
- Error tracking must scrub tokens, auth headers and personal content before sending.

## Testing requirements
- Docker image builds and starts with only `.env.example`-documented variables set. Missing variables fail fast.
- `/health` and `/ready` behave correctly in the container. `/ready` fails when the database is unreachable.
- A restore drill from the backup to a fresh database succeeds, with the result and duration recorded.
- Worker-sleep scenario: after a simulated pause, sweepers recover overdue jobs.
- Load test (§12.4) on the actual free-tier setup, with limits observed and documented.

## Definition of done
- Every chosen provider has a verified, dated limits record. The worker, connection and backup strategies are documented and tested. No secrets are committed. Health and readiness work. The restore has been tested. Operational limitations are written down (Phase 10 acceptance).

## Documentation requirements
- `FREE-TIER-CONSTRAINTS.md` (Phase 0) and `docs/deployment/`: provider evaluation tables with sources and dates, the architecture as deployed, env variable reference, backup and restore procedure with drill results, monitoring and quotas, runbooks, and known limitations. Re-verify and update them when a provider changes its terms. An ADR for each provider selection.
