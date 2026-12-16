# ADR 0013 — Phase 9: reports, notifications, reviews, analytics

Status: Accepted (2026-12-17)

## Context
Phase 9 adds reports, notifications, reviews and admin analytics on the free tier. There is no worker process (ADR 0011).

## Decision
- **Reports:** a small in-repo PDF writer (no new dependency). PDFs go to Supabase Storage through `integrations/storage/supabase.js`. The upload runs outside the database transaction. Downloads use 300-second signed URLs and write a DocumentAccessLog row. Without storage configured, release returns 503.
- **Notifications:** fan-out from BOOKING outbox events runs as a maintenance task and is idempotent (one IN_APP delivery per event). EMAIL deliveries queue as PENDING. A mailer adapter is injectable but not wired yet. Quota errors set DEFERRED_QUOTA with backoff. There is no preferences model yet.
- **Reviews:** one review per COMPLETED booking. Users can report a review. Admins hide or unhide reviews, and each action is audited through AdminAction.
- **Analytics:** read-only aggregate queries over PostgreSQL. There is no warehouse.
- Commissions and subscriptions are skipped per D-08.

## Consequences
Email delivery and live Supabase use need configuration and approval. Preferences come later.
