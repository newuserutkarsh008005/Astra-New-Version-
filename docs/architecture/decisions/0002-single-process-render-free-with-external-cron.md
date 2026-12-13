# 0002 — API and worker in one Render free process, driven by an external cron

- **Status:** Accepted on 2026-12-13 under authority the project owner delegated in chat ("giving you full authority"). Marked for the owner's re-review; reopen with a new ADR if they disagree. Worker mode B (cron-drained) is the default until measurement V-3 (FREE-TIER-CONSTRAINTS.md §11) picks the final mode.
- **Date:** 2026-12-13
- **Decision owner:** Project owner (D-03); worker mode by engineering after measurement

## Context

- ARCHITECTURE.md §2 and §7 require a separate worker process: "The API process and worker process should be independently deployable."
- §11.4 warns: "Do not silently assume that a sleeping web service is suitable for durable background processing."
- The owner chose Render free plus a free external cron (D-03) and Neon free (D-02).
- On Render free (FREE-TIER-CONSTRAINTS.md §2, figures to *verify*):
  - there is no free background worker or cron job type;
  - a web service sleeps after about 15 minutes with no traffic;
  - about 750 instance hours a month cover only one always-on service.
- On Neon free (§3), compute is limited to about 100 CU-hours a month. pg-boss polling keeps the database awake.

## Considered alternatives

1. **A separate worker on another free host**, such as Koyeb or another provider with a free always-on instance. This adds a second platform, second secrets and second deploys, and its free plans change often. It still does not solve Neon compute hours.
2. **A second Render free web service as the worker.** It would also sleep, and two services exceed the instance hours.
3. **A paid Render worker.** Ruled out by the free-tier rule (NFR-3).
4. **One process with both roles, triggered by an external cron (selected), with three possible worker modes:**
   - A: always polling;
   - B: drained by the cron;
   - C: polling only while awake.
   These are described in FREE-TIER-CONSTRAINTS.md §3.1.

## Selected approach

- **One codebase, two entry points:**
  - `src/server.js` starts the API, plus pg-boss work as the chosen mode allows;
  - `src/worker.js` starts workers only.

  On Render free only `server.js` is deployed. Moving the worker to its own process later only needs a deploy change, so the §7 requirement that they can be deployed separately still holds in the code.
- **Correctness never depends on jobs running on time:**
  - expiry is checked when data is read (M-1);
  - jobs select by state (M-2).
- An external cron (cron-job.org) calls `POST /internal/maintenance/run`. The call carries a secret header and returns `202`. The work runs as a singleton, is idempotent and is bounded in time (FREE-TIER-CONSTRAINTS.md §7).
- Long AI jobs and short business jobs use separate queues and concurrency settings. AI jobs have concurrency 1.
- **The default worker mode is B (drained by the cron)** until V-3 shows whether A or C fits inside Neon's compute allowance.

## Reasons

- It meets the owner's choice of hosting at no cost.
- There is one platform to operate.
- The code keeps the API/worker split, so moving to a dedicated worker later only changes configuration.

## Consequences

- **Delay:** background work can wait up to one cron interval (5–15 min) when nobody is using the app. This is acceptable for:
  - reminders, which are scheduled with lead time;
  - notifications;
  - AI processing;
  - reconciliation.

  It is not acceptable for anything that decides correctness, which is why M-1 exists.
- **Contention:** API requests and jobs share about 0.1 CPU and 512 MB. AI jobs and the backup job must stream and must not hold large data in memory (M-8).
- **Risk:**
  - if the free plan's terms forbid keep-alive pinging, or the allowances change, this record must be revisited;
  - exceeding Neon's compute allowance means a **full outage**, so the Neon compute alert in CAPACITY-REQUIREMENTS.md §7 is mandatory.
- **ARCHITECTURE.md changes needed when this record is accepted:**
  - §2 and §7: state that the separate worker deployment is the target, and that on the free plan both roles run in one process;
  - §11: record the chosen worker mode.

## Revisit conditions

- V-3 shows that none of the modes fits within Neon free compute.
- Job delay causes user-visible problems.
- Queue depth or job age alerts fire repeatedly.
- The owner approves any paid hosting.
- A free host with an always-on worker that suits ASTRA becomes available and is verified.
