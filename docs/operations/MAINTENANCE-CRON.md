# Maintenance scheduler (production)

There is no worker process. All periodic work runs in one idempotent call:
`POST /internal/maintenance/run` with header `x-maintenance-secret`. It returns 202. The route
is hidden (404) unless `MAINTENANCE_CRON_SECRET` is set.

Each run does the following:
- Expires booking holds and proposals.
- Reconciles payments and refunds.
- Syncs meetings.
- Runs AI jobs.
- Fans out and sends notification emails (Brevo).

Emails are therefore sent on the next run after the event, not instantly. Running it twice is
harmless: email deliveries are claimed with a guarded update, so none is sent twice.

## Scheduler: GitHub Actions (free)
`.github/workflows/maintenance-cron.yml` runs every 5 minutes. It can also be run by hand from
the Actions tab.

1. Repository → Settings → Secrets and variables → Actions. Add:
   - `MAINTENANCE_URL` = `https://<api-host>/internal/maintenance/run`
   - `MAINTENANCE_CRON_SECRET` = the same long random value as the server env.
2. Run the workflow once by hand. Check that the run log shows `HTTP 202`.

GitHub notes:
- Scheduled runs can be delayed during busy periods, and 5 minutes is the minimum interval.
- GitHub disables schedules in public repositories after 60 days without commits. Re-enable
  the workflow in the Actions tab if that happens.

Alternative: cron-job.org (free, 1-minute interval). Use the same URL, method POST, and a custom
header `x-maintenance-secret`. Use only one scheduler. Two schedulers are harmless, but they
waste free-tier quota.

## Server environment for email
- `MAINTENANCE_CRON_SECRET`: at least 32 random characters. Never commit or log it.
- The Brevo API key, and a sender address verified in Brevo. A verified domain (SPF/DKIM)
  keeps emails out of spam.
- `FRONTEND_ORIGIN`: the deployed frontend URL. It is the first origin, and the email
  "View session" link is built from it.
- Production migrations applied (`prisma migrate deploy`).

## Checking it works
- The workflow run log shows `HTTP 202`; admin job status shows queued and failed work.
- A failed send stays queued and is retried on the next run.
