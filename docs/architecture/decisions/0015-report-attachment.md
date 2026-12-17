# ADR 0015 — Astrologer-uploaded report attachment

Status: Accepted (2026-12-17)

## Context
The owner astrologer needs to send a hand-prepared PDF with the AI-generated report. The customer must never receive one without the other.

## Decision
- Add `Report.attachmentObjectId` (nullable, unique, FK to StoredObject, ON DELETE RESTRICT). It reuses the existing storage adapter and StoredObject (`REPORT_PDF`). There is no new table.
- `PUT /reports/:id/attachment` takes a raw body and is limited to the owner (the first `ASTROLOGER_EMAILS` entry). The file must be `application/pdf`, start with `%PDF-`, and be at most 10 MB. It is only accepted while the report is DRAFT or APPROVED.
- The upload to storage happens outside the transaction. Linking the file is a guarded update. A replacement upload marks the previous object DELETED.
- Release runs in one transaction. The guard includes the current `attachmentObjectId`. The attachment's ownership moves to the customer only if it is still UPLOADED. Otherwise the whole release rolls back with 409 `REPORT_ATTACHMENT`.
- Download returns a signed `attachmentUrl` next to `url`, and logs a document access row for each.

## Consequences
- One attachment per report. Supporting several would need a join table.
- An upload whose transaction fails can leave an orphan object in storage. This is accepted, and a cleanup pass can be added later.
