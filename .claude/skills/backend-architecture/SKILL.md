---
name: backend-architecture
description: ASTRA modular-monolith architecture rules. Use when creating or restructuring modules, deciding where code belongs, adding cross-module calls, introducing a dependency or infrastructure component, starting or closing an implementation phase, or writing an architecture decision record (ADR).
---

# Backend Architecture (ASTRA)

## Purpose and activation
Keeps ASTRA a clean modular monolith with clear module ownership and sequential phases. Activate when:
- Starting work in a phase, or claiming a phase is complete.
- Creating a new module, folder, integration or shared utility.
- One module needs data or behaviour owned by another.
- Someone proposes new infrastructure (cache, broker, search, extra service) or a new npm dependency.
- An architecture decision in ARCHITECTURE.md needs to change.

Reference: ARCHITECTURE.md §3 (decisions), §4 (module structure and ownership), §14 (rules), §15–16 (phases), §17 (repository), §19 (ADR policy).

## ASTRA-specific rules
1. **One deployable application, two process roles.** `src/server.js` runs the HTTP API, and a separate worker entry point runs pg-boss workers. Both share modules and the database. They must be deployable independently (§7).
2. **Module ownership comes from §4.1.** Every model, table, queue and route has exactly one owning module. If ownership is unclear, record it as an open decision. Do not guess.
3. **Module boundary.** Other modules call a module only through its public entry point (for example `modules/bookings/index.js`, which exports services). Never deep-import another module's repository, internal helpers or Prisma queries.
4. **Layering inside a module:** routes → controller (HTTP only) → service (business rules, transactions) → repository/data access (only where it removes real duplication). Controllers never call Prisma directly.
5. **`core/` is infrastructure only:** errors, middleware, security primitives, validation helpers, HTTP utilities. Business rules never go into `core/` or `utils/`.
6. **`integrations/` holds provider adapters** (Razorpay, Google, AI, transcription, storage, notifications). Business modules depend on an adapter interface, never on a vendor SDK.
7. **Excluded technologies** (§14.1): microservices, Kubernetes, Kafka, Redis, Elasticsearch, a separate analytics warehouse, a workflow engine. Adding one requires an accepted ADR backed by a measured problem.
8. **Phase gating.** Work only on the current phase in CLAUDE.md. Code for a later phase (for example payments during Phase 5) is out of scope unless the current phase needs a minimal interface for it.
9. **Create only what the phase needs.** The tree in §4 is a target, not a scaffold. Do not create empty module folders.
10. **The old ASTRA repository is reference-only.** Read it for business rules and workflows, verify what it claims, and rewrite cleanly.

## Workflow
1. Read the current phase's tasks, deliverables and acceptance criteria in §15.
2. Inspect the existing `src/`, `prisma/` and `docs/` so you extend what exists instead of duplicating it.
3. Name the owning module for every new piece of behaviour or data.
4. If the change alters a decision in ARCHITECTURE.md, write the ADR first (`docs/architecture/decisions/NNNN-title.md`, fields from §19). Implement only after it is accepted.
5. Implement inside module boundaries, then add tests (see `backend-testing-quality`).
6. Update docs and mark the feature status using the §18 labels.
7. Before declaring a phase complete, check each acceptance criterion explicitly and cite evidence (test output, document path).

## Design patterns
- **Public module API:** `index.js` re-exports a small set of service functions. Callers depend on behaviour, not tables.
- **Cross-module reads in one transaction:** when a workflow spans modules (for example a booking plus its payment), the orchestrating service passes a Prisma transaction client (`tx`) into the other module's service function. It does not reach into that module's tables.
- **Domain events through the outbox:** side effects in other modules or external systems (notifications, meeting creation) go through a transactional outbox row and a job, not direct synchronous calls (see `booking-payment-reliability`).
- **Adapter interface:** `integrations/<provider>/` implements plain async functions with normalized inputs and outputs and normalized errors (retryable or permanent).
- **Dependency injection without a framework:** pass dependencies (adapters, clock, prisma) as function parameters or factory arguments so they are testable. Do not add a DI container.

## Common mistakes to avoid
- Fat controllers that hold business rules or Prisma calls.
- A "shared" or "common" module that becomes a dumping ground for business logic.
- Circular imports between modules. If A needs B and B needs A, extract the workflow into an orchestrating service or use an event.
- Adding Redis "for caching" or a queue broker before PostgreSQL and pg-boss have been measured as insufficient.
- Copying the old repository's structure or schema without review.
- Scaffolding all 23 modules on day one.
- Treating a file's existence as "done" (§18).

## Security considerations
- Authorization is enforced in the service or route layer of the owning module, never assumed from the caller.
- Secrets are read only through `config/env.js`. Modules never read `process.env` directly.
- Adapters must never log raw provider payloads that contain tokens or personal data.

## Testing requirements
- Every module's public service functions get unit tests for business rules and integration tests for persistence.
- Add a boundary check (lint rule or a simple test) that fails when one module imports another module's internals, once there is more than one module.

## Definition of done
- The code sits in the correct owning module, with no boundary violations.
- No unapproved technology was introduced.
- Phase acceptance criteria are checked and evidenced.
- Feature status is recorded with a §18 label.

## Documentation requirements
- New or changed module ownership: update ARCHITECTURE.md §4.1 or `docs/architecture/`.
- Any decision change: an ADR in `docs/architecture/decisions/`.
- Conflicts between a request and the approved architecture are reported to the user, not silently resolved.
