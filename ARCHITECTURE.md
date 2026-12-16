# ASTRA Backend

**Backend Architecture, Database Design, Engineering Decisions \& Implementation Roadmap**

| Project detail | Decision |
| --- | --- |
| Project | ASTRA |
| Repository | `astra-backend` |
| Project type | Astrology Consultation Platform |
| Architecture | Modular Monolith |
| Initial capacity target | 2,000 registered users |
| One-year target | 10,000 registered users |
| Backend runtime | Node.js |
| Backend framework | Express.js |
| Language | JavaScript (ES Modules) |
| Database | PostgreSQL |
| ORM | Prisma |
| Background jobs | pg-boss |
| Deployment policy | Free-tier services only |
| Frontend scope | Excluded |
| Development strategy | Build from scratch |

> **Accepted amendments (2026-12-13).** These ADRs change parts of this document. Where they conflict with the text below, the ADR wins:
> - [ADR 0001](docs/architecture/decisions/0001-google-only-login.md): Google sign-in is the only login method (changes §6.1, §5 auth models).
> - [ADR 0002](docs/architecture/decisions/0002-single-process-render-free-with-external-cron.md): one process on Render free with an external cron; worker mode B until measured (changes §7, §11.4).
> - [ADR 0003](docs/architecture/decisions/0003-meet-and-frontend-live-transcription.md): Google Meet, live transcription in the browser, no recordings or backend transcription (changes §6.4, §6.5, §8.3, §8.4; Recordings and Transcription modules dropped).
> - [ADR 0004](docs/architecture/decisions/0004-single-owner-astrologer-scope.md): one owner-astrologer, no commissions or onboarding (changes §4.1; Commissions module dropped, Subscriptions replaced by packs).
>
> Detailed requirements: `docs/requirements/`. Module ownership for the reduced scope: `docs/architecture/MODULES.md`.

---

# 1\. Project Overview

ASTRA is an astrology consultation platform designed to connect customers with astrologers through structured consultations, appointment booking, payments, video meetings, and AI-powered consultation intelligence.

The backend will provide the complete business logic, data management, integrations, automation, security, and operational infrastructure required by the platform.

A key differentiator is **Consultation Intelligence**: ASTRA should not simply store individual consultation records. It should build a structured, longitudinal understanding of a customer's consultation history, extracted insights, reports, and relevant historical context.

The system will be developed as a new backend repository. The existing ASTRA project will be retained separately as a reference for business requirements, previously implemented workflows, and useful technical lessons.

## 1.1 Primary objectives

1. Build a clean backend from scratch.
2. Design a new database architecture rather than blindly reusing the old schema.
3. Establish clear module ownership and boundaries.
4. Implement reliable booking and payment workflows.
5. Integrate video consultations and recording ingestion.
6. Build an AI-powered transcription and consultation intelligence pipeline.
7. Maintain secure, structured customer consultation histories.
8. Deploy using free-tier infrastructure exclusively.
9. Support 2,000 registered users initially and target 10,000 within one year.
10. Keep the architecture maintainable and extensible without premature microservices.

## 1.2 Scope

### Included

- Backend architecture.
- REST APIs.
- Authentication and authorization.
- PostgreSQL database architecture.
- Prisma models and migrations.
- Customer and astrologer management.
- Services and availability.
- Booking and slot management.
- Payments and refunds.
- Video consultation integration.
- Recording ingestion.
- Transcription and AI processing.
- Consultation intelligence.
- Reports and document management.
- Notifications and background jobs.
- Admin and business logic APIs.
- Testing and reliability.
- Deployment and monitoring.

### Excluded

- Frontend development.
- UI/UX implementation.
- React or other frontend application development.
- Frontend deployment.
- Mobile application development.

The backend must expose stable APIs that a separately maintained frontend can consume.

---

# 2\. Capacity and Growth Strategy

ASTRA's capacity target is defined using registered users, not simultaneous active users.

| Metric | Initial target | One-year target |
| --- | ---: | ---: |
| Registered users | 2,000 | 10,000 |
| Architecture | Modular monolith | Modular monolith |
| API deployment | One instance initially | Horizontally scalable when required |
| Worker deployment | Separate worker process | Independently scalable workers |
| Database | PostgreSQL | PostgreSQL |
| Job processing | pg-boss | pg-boss |

Registered users do not directly determine server capacity. Actual infrastructure requirements depend on concurrent traffic, booking frequency, consultation volume, audio processing, database activity, and external API usage.

## 2.1 Initial performance targets

These are engineering acceptance targets to validate through load testing, not guaranteed production capacity.

- 100 simultaneous API users in an initial load test.
- Sustained 50 requests per second in the agreed test workload.
- Burst testing at 100 requests per second.
- Booking concurrency tests with multiple customers competing for the same slot.
- Payment webhook duplicate-delivery tests.
- Background job retry and recovery tests.
- Database connection and query-performance monitoring.

Ordinary database-backed API requests should target a p95 response time below 500 ms under the defined test workload, excluding external provider latency.

---

# 3\. Architecture Decisions

## 3.1 Architecture: Modular Monolith

ASTRA will use a modular monolith instead of microservices.

A modular monolith provides:

- One deployable backend application.
- Clearly separated business modules.
- Shared database infrastructure.
- Controlled inter-module communication.
- Simpler local development.
- Lower deployment complexity.
- Lower infrastructure cost.
- Easier transaction management.

The architecture should allow individual workloads to be separated into independent processes later without requiring a complete rewrite.

### Architectural principles

1. Each module owns its business logic.
2. Controllers handle HTTP concerns, not business rules.
3. Services implement application and domain operations.
4. Repositories or data-access services isolate persistence where useful.
5. Modules must not directly manipulate another module's internal implementation.
6. Shared utilities must not become a place for arbitrary business logic.
7. External integrations must be isolated behind provider adapters.
8. Database transactions must be kept as short as practical.
9. External API calls should not run inside long-running database transactions.
10. Important asynchronous side effects must be recoverable.

## 3.2 High-level architecture

``` mermaid
flowchart TD
    CLIENT[External API Clients]
    API[Express REST API]
    AUTH[Authentication and Authorization]
    MODULES[Business Modules]
    DB[(PostgreSQL)]
    QUEUE[pg-boss Job Queue]
    WORKER[Background Workers]
    STORAGE[Object Storage]
    PAYMENT[Razorpay]
    MEET[Google Meet]
    AI[AI and Transcription Providers]
    NOTIFY[Notification Providers]

    CLIENT --> API
    API --> AUTH
    AUTH --> MODULES
    MODULES --> DB
    MODULES --> QUEUE
    QUEUE --> WORKER
    WORKER --> DB
    WORKER --> STORAGE
    WORKER --> PAYMENT
    WORKER --> MEET
    WORKER --> AI
    WORKER --> NOTIFY
```

This is a logical architecture. Actual process and deployment boundaries will be finalized during implementation.

## 3.3 Technology stack

| Layer | Technology | Reason |
| --- | --- | --- |
| Runtime | Node.js | JavaScript backend runtime |
| Framework | Express.js | Lightweight HTTP framework |
| Language | JavaScript ES Modules | Consistent with the project requirement |
| Database | PostgreSQL | Relational integrity and transactional workflows |
| ORM | Prisma | Schema management and type-safe database access |
| Background jobs | pg-boss | PostgreSQL-backed persistent job processing |
| Authentication | JWT and secure session/token lifecycle | API authentication |
| Payments | Razorpay | Payment processing |
| Video consultations | Google Meet | Consultation meetings |
| AI processing | Provider adapters | Transcription and intelligence workflows |
| Object storage | Provider abstraction | Audio, recordings and PDF storage |
| Logging | Pino | Structured logging |
| Error tracking | Sentry free tier or alternative | Production error visibility |
| Reverse proxy | Nginx, if required by hosting | HTTP routing and TLS termination |
| Containerization | Docker | Reproducible environments |
| Testing | Node.js test runner or Jest | Automated testing |

Exact versions and provider compatibility must be pinned and verified during the foundation phase.

---

# 4\. Backend Module Architecture

The backend will be organized by business domain.

Proposed module structure:

``` text
src/
├── app.js
├── server.js
│
├── config/
│   ├── env.js
│   ├── database.js
│   ├── logger.js
│   └── constants.js
│
├── core/
│   ├── errors/
│   ├── middleware/
│   ├── security/
│   ├── validators/
│   ├── utils/
│   └── http/
│
├── modules/
│   ├── auth/
│   ├── users/
│   ├── customers/
│   ├── astrologers/
│   ├── services/
│   ├── availability/
│   ├── slots/
│   ├── bookings/
│   ├── payments/
│   ├── refunds/
│   ├── consultations/
│   ├── meetings/
│   ├── recordings/
│   ├── transcription/
│   ├── ai-processing/
│   ├── consultation-intelligence/
│   ├── reports/
│   ├── documents/
│   ├── notifications/
│   ├── subscriptions/
│   ├── commissions/
│   ├── admin/
│   └── analytics/
│
├── integrations/
│   ├── razorpay/
│   ├── google/
│   ├── ai-providers/
│   ├── transcription-providers/
│   ├── storage/
│   └── notifications/
│
├── jobs/
│   ├── definitions/
│   ├── workers/
│   ├── schedules/
│   └── registry.js
│
├── database/
│   ├── prisma.js
│   └── transactions.js
│
├── observability/
│   ├── metrics/
│   └── tracing/
│
└── routes/
    └── index.js
```

The structure is a proposed starting point, not a requirement to create empty folders for every domain immediately.

## 4.1 Module ownership

| Module | Responsibility |
| --- | --- |
| Auth | Registration, login, OAuth, sessions and tokens |
| Users | Shared account identity and user lifecycle |
| Customers | Customer profile and preferences |
| Astrologers | Astrologer profile, verification and onboarding |
| Services | Consultation products and pricing |
| Availability | Astrologer schedules and working hours |
| Slots | Slot generation, reservation and availability |
| Bookings | Booking lifecycle and rescheduling |
| Payments | Payment orders, verification and reconciliation |
| Refunds | Refund lifecycle and provider communication |
| Consultations | Consultation lifecycle |
| Meetings | Google Meet integration |
| Recordings | Recording metadata and ingestion |
| Transcription | Audio transcription |
| AI Processing | Summaries and structured extraction |
| Consultation Intelligence | Longitudinal customer insights |
| Reports | Report generation |
| Documents | Secure document storage and access |
| Notifications | Email and other notification workflows |
| Subscriptions | Customer subscription management |
| Commissions | Astrologer earnings and platform fees |
| Admin | Administrative operations |
| Analytics | Business and operational reporting |

---

# 5\. Database Architecture

## 5.1 Database decision

PostgreSQL will be the primary source of truth.

Prisma will be used for schema management, database access, and migrations.

The database will be redesigned from scratch.

The existing database schema may be inspected to understand business requirements, but its models, relations, indexes, and constraints must not be copied without review.

## 5.2 Database design principles

- Use normalized relational structures for transactional data.
- Avoid unnecessary duplication of customer and astrologer information.
- Use foreign keys for referential integrity.
- Use unique constraints for business invariants.
- Add indexes based on real query patterns.
- Use transactions for operations that must succeed or fail together.
- Use explicit state transitions for bookings, payments and consultations.
- Use UTC timestamps for persisted event times.
- Store user and astrologer timezones explicitly where required.
- Store monetary values using an appropriate exact representation, not floating-point arithmetic.
- Keep large audio and PDF files outside PostgreSQL.
- Store object-storage references and metadata in PostgreSQL.
- Add audit history for sensitive business operations.
- Design data retention and deletion policies before production.

## 5.3 Proposed database domains

The following is the initial logical entity inventory. It is not the finalized Prisma schema. Exact models, relations, optionality, constraints, and enum values will be established during Phase 2.

### A. Identity and authentication

Potential entities:

- User
- CustomerProfile
- AstrologerProfile
- AdminProfile, if required
- OAuthAccount
- OAuthState
- Session
- RefreshToken
- PasswordResetToken
- EmailVerificationToken
- AuditLog

### B. Astrologer management

- AstrologerProfile
- AstrologerVerification
- AstrologerDocument
- AstrologerSpecialization
- AstrologerLanguage
- AstrologerReview

Avoid creating duplicate user identity records for astrologers.

### C. Services and availability

- Service
- ServiceCategory
- AstrologerService
- AvailabilitySchedule
- AvailabilityException
- TimeOff
- Slot
- SlotReservation

The final design must define whether slots are generated dynamically, persisted, or managed using a hybrid approach.

### D. Booking and payments

- Booking
- BookingStatusHistory
- Payment
- PaymentAttempt
- WebhookEvent
- Refund
- TransactionalOutbox
- PaymentJob, only if a separate domain-specific job record is justified
- Commission
- Payout, if required by the settlement model

Payment and booking states must be explicitly defined.

### E. Consultations and meetings

- Consultation
- Meeting
- MeetingParticipant, if required
- Recording
- RecordingAsset
- ConsultationConsent

### F. AI processing

- TranscriptionJob
- Transcript
- TranscriptSegment
- AIProcessingJob
- AIProcessingResult
- AIExtraction
- AIModelUsage
- ProcessingAttempt

### G. Consultation intelligence

- CustomerTimelineEvent
- ConsultationInsight
- CustomerContext
- InsightSource
- HistoricalPattern
- ContextSnapshot

These models require careful provenance and privacy design. Every generated insight should be traceable to its source consultation or other authorized source.

### H. Reports and documents

- Report
- ReportVersion
- Document
- DocumentAccessLog

### I. Notifications and administration

- Notification
- NotificationPreference
- NotificationDelivery
- AdminAction
- SupportTicket, if included in the final product requirements.

### J. Subscriptions and analytics

- SubscriptionPlan
- Subscription
- SubscriptionPayment
- CommissionRule
- AnalyticsEvent, if event-level storage is justified.

## 5.4 Important database invariants

The final schema must enforce or reliably implement the following:

1. A customer cannot confirm two overlapping bookings for the same reserved slot.
2. A slot cannot be booked by two customers simultaneously.
3. A payment provider event cannot be applied twice.
4. A payment must belong to the correct booking.
5. A refund must refer to a valid payment and follow permitted state transitions.
6. A consultation must be associated with the correct booking.
7. A recording must belong to an authorized consultation.
8. An AI result must be traceable to its source input and processing version.
9. A report must have an identifiable owner and access policy.
10. Sensitive customer data must not be exposed across accounts.

Database constraints and transaction logic must work together. Application-level checks alone are insufficient for critical concurrency guarantees.

## 5.5 Database indexing strategy

Indexes will be derived from actual API queries and workload testing.

Likely index candidates include:

- User email and normalized identity.
- OAuth provider and provider account ID.
- Astrologer verification status.
- Service and astrologer relationships.
- Availability date ranges.
- Slot start time, status and astrologer.
- Booking customer, astrologer and status.
- Booking reservation expiry.
- Payment provider order ID and payment status.
- Webhook event provider ID.
- Consultation booking ID and status.
- Pending AI jobs and retry schedules.
- Customer timeline event date.
- Report ownership and creation date.

Do not add every possible index automatically. Indexes increase write cost and storage usage.

## 5.6 Database migration policy

- All schema changes must use Prisma migrations.
- Production migrations must be reviewed before execution.
- Never modify an already-applied production migration to change history.
- Destructive migrations require a documented migration and rollback strategy.
- Database backups must be tested through restoration.
- Prisma schema and migration history must remain consistent.

---

# 6\. Core Business Workflows

## 6.1 Authentication workflow

``` text
Registration
    ↓
Account Creation
    ↓
Email / Identity Verification
    ↓
Login
    ↓
Session / Token Issuance
    ↓
Authenticated API Access
    ↓
Token Refresh / Session Revocation
```

Support:

- Email-based authentication.
- Google OAuth.
- Secure password storage if password login is enabled.
- Session lifecycle management.
- Role-based permissions.
- Account recovery.
- Login and security audit events.

Google login and Google Meet authorization are separate authorization concerns.

## 6.2 Booking workflow

``` text
Customer selects astrologer
    ↓
Customer selects service
    ↓
Customer selects available slot
    ↓
Slot reservation
    ↓
Booking created as PENDING
    ↓
Payment order created
    ↓
Customer completes payment
    ↓
Payment verification / webhook
    ↓
Booking CONFIRMED
    ↓
Slot BOOKED
    ↓
Consultation scheduled
```

The system must handle:

- Slot expiry.
- Concurrent reservations.
- Payment failure.
- Duplicate payment webhooks.
- Delayed provider callbacks.
- Customer cancellation.
- Astrologer cancellation.
- Rescheduling.
- Refunds.
- Reconciliation.

All payment state transitions must be idempotent and auditable.

## 6.3 Payment workflow

Razorpay will be integrated through a dedicated provider adapter.

Important decisions:

- Never trust frontend payment-success claims.
- Verify payment signatures on the backend.
- Verify webhook signatures against the original raw request body.
- Store provider event identifiers for idempotency.
- Keep financial state transitions transactional.
- Use an outbox or equivalent durable mechanism for external side effects.
- Reconcile payments whose final state is uncertain.
- Never assume a webhook arrives exactly once or in order.
- Define refund and failed-payment recovery rules.

## 6.4 Consultation workflow

``` text
Confirmed Booking
    ↓
Consultation Created
    ↓
Meeting Provisioned
    ↓
Consultation Starts
    ↓
Consultation Ends
    ↓
Recording Becomes Available
    ↓
Recording Ingestion
    ↓
Transcription
    ↓
AI Processing
    ↓
Consultation Intelligence
    ↓
Report Generation
    ↓
Customer Access
```

Every step should be independently observable and recoverable.

## 6.5 AI processing workflow

The AI pipeline should not execute synchronously inside a customer-facing API request.

``` text
Recording Ingestion
    ↓
Audio Validation
    ↓
Transcription Job
    ↓
Transcript Storage
    ↓
Transcript Quality Checks
    ↓
Summarization Job
    ↓
Structured Extraction
    ↓
Consultation Insights
    ↓
Customer Context Update
    ↓
Report Generation
```

The system should retain:

- Processing status.
- Provider and model identifiers.
- Input and output references.
- Processing version.
- Retry count.
- Failure reason.
- Usage and cost metadata.
- Source provenance.

AI-generated insights must be distinguished from verified customer-provided facts.

---

# 7\. Background Job Architecture

pg-boss will provide persistent background job processing using PostgreSQL.

Potential job categories:

| Queue | Responsibility |
| --- | --- |
| booking | Reservation expiry and booking maintenance |
| payments | Payment reconciliation and refund processing |
| meetings | Meeting creation and synchronization |
| recordings | Recording ingestion and validation |
| transcription | Audio transcription |
| ai-processing | Summaries and structured extraction |
| reports | PDF report generation |
| notifications | Email and other notifications |
| maintenance | Cleanup and scheduled maintenance |

The queue structure may be adjusted based on actual workload.

## 7.1 Job reliability principles

- Jobs must be idempotent where possible.
- Use retry policies with bounded attempts.
- Use exponential backoff where appropriate.
- Record failures and processing metadata.
- Avoid duplicate side effects.
- Define dead-letter or manual recovery handling.
- Use job-level timeouts.
- Monitor queue depth and job age.
- Separate long-running AI jobs from short business jobs.
- Do not rely on in-memory timers for durable scheduled work.

The API process and worker process should be independently deployable.

---

# 8\. External Integrations

## 8.1 Razorpay

Responsibilities:

- Order creation.
- Payment verification.
- Webhook processing.
- Refund requests.
- Payment reconciliation.

Provider credentials must be stored in server-side environment variables or secret-management facilities, never committed to Git.

## 8.2 Google OAuth and Google Meet

These are separate integration flows.

Google OAuth login provides identity authentication.

Google Meet authorization provides permission to create or access meeting resources.

Meet integration responsibilities:

- Authorization and token lifecycle.
- Meeting creation.
- Meeting metadata synchronization.
- Recording availability checks.
- Recording ingestion.

The system should request only the Google scopes needed for its functionality.

## 8.3 AI and transcription providers

Implement provider adapters so that changing AI or transcription vendors does not require rewriting business modules.

Provider-specific code must remain outside the core consultation intelligence domain.

## 8.4 Object storage

Audio files, recordings and generated PDFs should be stored in object storage.

The backend database should store:

- Object key.
- Provider.
- File size.
- MIME type.
- Checksum where appropriate.
- Ownership.
- Upload status.
- Access policy.
- Retention information.

Storage provider selection is subject to the free-tier evaluation in Phase 0 and Phase 10.

---

# 9\. API Architecture

## 9.1 API versioning

All business APIs will use:

`/api/v1`

Example route groups:

``` text
/api/v1/auth
/api/v1/users
/api/v1/customers
/api/v1/astrologers
/api/v1/services
/api/v1/availability
/api/v1/slots
/api/v1/bookings
/api/v1/payments
/api/v1/refunds
/api/v1/consultations
/api/v1/meetings
/api/v1/recordings
/api/v1/transcriptions
/api/v1/ai
/api/v1/reports
/api/v1/documents
/api/v1/notifications
/api/v1/subscriptions
/api/v1/admin
/api/v1/analytics
```

Routes are a proposed namespace. They should be implemented only when their corresponding modules are ready.

## 9.2 API conventions

- Consistent HTTP status codes.
- Centralized error handling.
- Request validation.
- Authentication and permission middleware.
- Pagination for list endpoints.
- Consistent response structure.
- Explicit API versioning.
- Request correlation IDs.
- Rate limiting.
- Idempotency keys for suitable mutation endpoints.
- Safe error messages without internal secrets or stack traces.

## 9.3 Health endpoints

The backend should expose separate operational endpoints:

- `/health` — process liveness.
- `/ready` — readiness of critical dependencies.
- `/metrics` — protected operational metrics, if enabled.

Readiness checks should include the database and other dependencies required for the service to accept traffic.

---

# 10\. Security and Privacy

Security is a foundational requirement, not a final deployment task.

## 10.1 Authentication and authorization

- Secure password hashing.
- Short-lived access credentials where appropriate.
- Refresh-token rotation and revocation.
- Session management.
- Role-based access control.
- Resource ownership checks.
- OAuth state validation.
- Secure cookie settings when cookies are used.
- Login rate limiting.
- Account recovery protection.

## 10.2 Data protection

- TLS for network communication.
- Encryption for sensitive stored credentials.
- Secure storage of provider tokens.
- Private object storage.
- Signed or authorized download URLs.
- Access logging for sensitive documents.
- Data retention policies.
- Backup protection.
- No secrets in application logs.

## 10.3 AI data protection

- Explicit consultation recording consent.
- Defined access rules for transcripts and summaries.
- Customer data isolation.
- Provider data-sharing review.
- AI processing audit history.
- Deletion and retention workflows.
- No use of private consultation data beyond authorized purposes.

---

# 11\. Free-Tier Deployment Strategy

**All deployment infrastructure and hosting must use free-tier services.**

No paid VPS, paid database plan, paid managed queue, or mandatory paid monitoring service will be introduced as a deployment dependency.

Free-tier availability and limits can change. Provider selection must be validated at implementation time.

## 11.1 Candidate infrastructure

| Requirement | Candidate | Validation required |
| --- | --- | --- |
| Backend hosting | Render, Koyeb or another eligible free tier | Persistent process support, sleep behaviour, CPU/RAM and limits |
| PostgreSQL | Neon or Supabase free tier | Storage, compute, connections, expiry and backup policy |
| Object storage | Cloudinary or an eligible S3-compatible provider | Audio/PDF limits, bandwidth and retention |
| Error monitoring | Sentry free tier or alternative | Event quota and retention |
| Logging | Provider logs or self-hosted lightweight logging | Retention and export |
| Background jobs | pg-boss | Runs against the selected PostgreSQL plan |
| Reverse proxy | Hosting-provider routing or Nginx where supported | TLS and deployment compatibility |
| CI | GitHub Actions free allowance | Minutes and concurrency |

These are candidates, not confirmed service selections.

## 11.2 Important free-tier limitations

Free services may impose:

- Sleeping or cold starts.
- Limited CPU and memory.
- Limited database storage.
- Limited concurrent database connections.
- Compute-hour limits.
- Bandwidth quotas.
- Temporary service suspension.
- Limited backups or point-in-time recovery.
- Limited log retention.
- Restrictions on long-running background workers.

A free deployment must not be described as high-availability or guaranteed production infrastructure unless those properties are independently demonstrated.

## 11.3 Free-tier selection criteria

Before finalizing any provider, evaluate:

1. Whether the service is genuinely free for the intended usage.
2. Whether a persistent Node.js worker is supported.
3. Whether scheduled jobs can run reliably.
4. Whether PostgreSQL connections are sufficient.
5. Whether storage supports consultation recordings.
6. Whether backups and restoration are possible.
7. Whether secrets and environment variables are supported.
8. Whether deployment can be automated.
9. Whether the provider allows the intended commercial use.
10. What happens when free quotas are exceeded.

## 11.4 Deployment architecture

The initial deployment should use the smallest supported free-tier arrangement.

Logical deployment:

``` text
API Hosting
    |
    +---- Express API
    |
    +---- Background Worker, if supported
    |
    +---- PostgreSQL
    |
    +---- Object Storage
    |
    +---- External Integrations
```

If the chosen free host cannot run API and worker processes reliably, evaluate a separate free-tier worker host. Do not silently assume that a sleeping web service is suitable for durable background processing.

## 11.5 Cost policy

The project will aim for zero mandatory infrastructure expenditure.

External services such as AI, transcription, payment processing, email, video recording, and storage may have separate usage limits or charges.

The implementation must document those costs and must not assume that a free hosting tier makes all third-party integrations free.

---

# 12\. Testing Strategy

Testing must be developed alongside each module.

## 12.1 Unit tests

Test:

- Business rules.
- State transitions.
- Validation.
- Permission checks.
- Provider adapter behaviour.
- Utility functions.

## 12.2 Integration tests

Test:

- Prisma database operations.
- Authentication flows.
- Booking transactions.
- Payment webhook handling.
- Background job processing.
- Recording ingestion.
- AI pipeline recovery.

## 12.3 Concurrency tests

Critical scenarios:

- Two customers attempting to reserve the same slot.
- Multiple payment webhooks for the same event.
- Duplicate job delivery.
- Simultaneous token refresh attempts.
- Concurrent cancellation and payment confirmation.
- Concurrent booking expiry and payment confirmation.

## 12.4 Performance tests

Initial acceptance workload:

| Test | Initial target |
| --- | ---: |
| Registered account dataset | 10,000 |
| Simultaneous API users | 100 |
| Sustained request rate | 50 requests/second |
| Burst request rate | 100 requests/second |
| Competing booking attempts | 50 |
| Duplicate webhook deliveries | 100 |
| Queued jobs | 100 |

The test environment, workload mix, duration, database size and hardware must be documented.

Measure:

- p50, p95 and p99 latency.
- Error rate.
- CPU and memory.
- Database connections.
- Slow queries.
- Lock contention.
- Queue depth.
- Job execution time.
- Provider failures.

---

# 13\. Observability and Operations

The backend must provide sufficient operational visibility.

## 13.1 Logging

Use structured logs.

Important fields:

- Timestamp.
- Severity.
- Request ID.
- Module.
- Operation.
- User identifier where safe and necessary.
- Booking or consultation reference where safe.
- Job ID.
- Error classification.
- Processing duration.

Never log passwords, access tokens, refresh tokens, payment secrets, full sensitive transcripts or private recording URLs.

## 13.2 Monitoring

Monitor:

- API availability.
- API latency.
- Error rate.
- Database availability.
- Database connection usage.
- Slow queries.
- Queue depth.
- Failed jobs.
- Payment webhook failures.
- Recording ingestion failures.
- AI processing failures.
- Storage usage.

## 13.3 Backup and recovery

Define:

- Database backup frequency.
- Retention period.
- Backup encryption.
- Restore procedure.
- Recovery Point Objective (RPO).
- Recovery Time Objective (RTO).

Free-tier database services may not provide the backup guarantees ASTRA needs. If necessary, implement an application-managed backup/export process within free-tier limits.

A backup is not considered verified until a restoration test succeeds.

---

# 14\. Development Decisions and Rules

These decisions apply to the new backend unless formally revised.

| Decision | Rationale |
| --- | --- |
| Separate backend repository | Keep the existing project untouched |
| Rebuild from scratch | Establish clean boundaries and avoid inherited design mistakes |
| New database design | Model actual business requirements |
| Modular monolith | Avoid premature distributed-system complexity |
| JavaScript ES Modules | Maintain consistency with the chosen stack |
| PostgreSQL | Reliable relational transactions |
| Prisma | Schema and migration management |
| pg-boss | Persistent background jobs without Redis initially |
| Free-tier deployment only | Zero mandatory infrastructure expenditure |
| No frontend work | Keep the project scope focused |
| Provider adapters | Avoid vendor lock-in |
| Database as source of truth | Consistent business state |
| Transactional outbox where needed | Reliable external side effects |
| Automated tests | Protect critical workflows |
| Sequential phases | Prevent premature implementation |

## 14.1 Technologies not selected initially

The following are intentionally excluded from the initial architecture unless measured requirements justify them:

- Microservices.
- Kubernetes.
- Kafka.
- Redis.
- Elasticsearch.
- Separate analytics warehouse.
- Dedicated distributed workflow engine.

Avoid adding infrastructure simply because it is commonly used in large systems.

---

# 15\. Implementation Roadmap

The implementation is divided into 11 phases.

Each phase must produce documented deliverables and pass its acceptance criteria before the next phase begins.

## Phase 0 — Requirements and product workflows

**Objective:** Establish exactly what the backend must support.

Tasks:

- Inspect the old ASTRA project as reference.
- Identify actual product capabilities.
- Define user roles and permissions.
- Document business workflows.
- Define booking and payment rules.
- Define consultation and AI requirements.
- Identify third-party integrations.
- Establish free-tier deployment constraints.
- Define initial and one-year capacity targets.

Deliverables:

- `REQUIREMENTS.md`
- `BUSINESS-WORKFLOWS.md`
- `INTEGRATIONS.md`
- `CAPACITY-REQUIREMENTS.md`
- `FREE-TIER-CONSTRAINTS.md`

Acceptance criteria:

- Every major feature has a defined workflow.
- Every external integration has a clear responsibility.
- Ambiguous business rules are recorded as open decisions.

## Phase 1 — Architecture and project foundation

**Objective:** Establish a maintainable backend architecture.

Tasks:

- Finalize modular monolith design.
- Define module ownership.
- Define dependency rules.
- Define configuration strategy.
- Define API conventions.
- Define error handling.
- Define logging.
- Define testing conventions.
- Create the new repository.
- Establish health and readiness endpoints.

Deliverables:

- Architecture documentation.
- Repository foundation.
- Configuration validation.
- Logging and error-handling infrastructure.
- API conventions.

Acceptance criteria:

- Application starts using validated configuration.
- Modules have documented ownership.
- Health and readiness endpoints behave correctly.
- No frontend implementation is introduced.

## Phase 2 — Database architecture and design

**Objective:** Finalize the new PostgreSQL database.

Tasks:

- Create ER diagram.
- Define entity relationships.
- Design authentication models.
- Design customer and astrologer models.
- Design availability and slot models.
- Design booking and payment models.
- Design consultation and meeting models.
- Design AI processing models.
- Design consultation intelligence models.
- Design report and document models.
- Define constraints and indexes.
- Review transaction boundaries.
- Audit migration strategy.

Deliverables:

- ER diagram.
- Data dictionary.
- Prisma schema.
- Initial migrations.
- Database indexing document.
- Database integrity tests.

Acceptance criteria:

- Every model has a clear owner.
- Relationships and deletion rules are documented.
- Critical invariants have database-level enforcement where possible.
- Migrations can be applied to a clean database.

## Phase 3 — Authentication and security

**Objective:** Build secure identity and access management.

Tasks:

- Registration.
- Login.
- Google OAuth.
- Password handling, if enabled.
- Session lifecycle.
- Token rotation.
- Logout and revocation.
- Role-based access control.
- Resource ownership checks.
- Rate limiting.
- Security audit logging.

Deliverables:

- Auth module.
- Authorization middleware.
- Security tests.
- Permission matrix.

Acceptance criteria:

- Unauthorized access is rejected.
- Cross-account access is prevented.
- Token/session revocation works.
- OAuth state validation prevents replay.

## Phase 4 — Customer and astrologer management

**Objective:** Build account and professional profile management.

Tasks:

- Customer profiles.
- Astrologer profiles.
- Astrologer onboarding.
- Verification workflows.
- Specializations and languages.
- Profile status.
- Administrative moderation.

Deliverables:

- Customer module.
- Astrologer module.
- Verification workflows.
- Access-control tests.

Acceptance criteria:

- Customer and astrologer lifecycles are consistent.
- Verification status is auditable.
- Sensitive profile operations are permission-protected.

## Phase 5 — Services, availability and booking

**Objective:** Build reliable appointment scheduling.

Tasks:

- Service catalog.
- Pricing.
- Astrologer-service mapping.
- Availability schedules.
- Timezone handling.
- Exceptions and time off.
- Slot generation.
- Slot reservation.
- Booking creation.
- Booking cancellation.
- Rescheduling.
- Expiry and recovery jobs.

Deliverables:

- Service module.
- Availability module.
- Slot engine.
- Booking module.
- Concurrency tests.

Acceptance criteria:

- Double booking is prevented.
- Reservation expiry works.
- Timezone calculations are correct.
- Booking state transitions are valid.
- Race conditions are tested.

## Phase 6 — Payments, refunds and financial integrity

**Objective:** Build reliable payment processing.

Tasks:

- Razorpay integration.
- Payment order creation.
- Payment verification.
- Webhook signature verification.
- Webhook idempotency.
- Transactional outbox.
- Payment failure recovery.
- Payment reconciliation.
- Refund processing.
- Commission calculations.

Deliverables:

- Payment module.
- Refund module.
- Outbox processing.
- Financial integrity tests.

Acceptance criteria:

- Duplicate webhooks do not duplicate financial effects.
- Failed payment recovery is deterministic.
- Refunds can be reconciled.
- Booking and payment states remain consistent.
- External API failures are recoverable.

Implementation notes: ADR 0010 and `docs/architecture/payments.md`. There is no commission (D-08), so the commission task is not applicable. Until Phase 7, refunds and reconciliation run from the maintenance trigger.

## Phase 7 — Consultations and video infrastructure

**Objective:** Build the consultation lifecycle.

Tasks:

- Consultation creation.
- Meeting provisioning.
- Google Meet authorization.
- Meeting synchronization.
- Consultation start and completion.
- Recording availability checks.
- Recording ingestion.
- Consent enforcement.
- Secure recording storage.

Deliverables:

- Consultation module.
- Meeting integration.
- Recording module.
- Integration tests.

Acceptance criteria:

- Meetings are associated with correct bookings.
- Duplicate meeting creation is handled.
- Recording ingestion is retryable.
- Access is restricted to authorized users.

## Phase 8 — AI processing and consultation intelligence

**Objective:** Implement ASTRA's core intelligence capabilities.

Tasks:

- Audio validation.
- Transcription.
- Transcript segmentation.
- AI summarization.
- Structured information extraction.
- Consultation tagging.
- Customer timeline generation.
- Cross-consultation context.
- Historical insights.
- AI usage tracking.
- Processing retries and recovery.

Deliverables:

- Transcription pipeline.
- AI processing pipeline.
- Consultation intelligence module.
- Provenance and quality tracking.

Acceptance criteria:

- AI jobs are recoverable.
- Every insight has source provenance.
- Customer histories remain isolated.
- Model and processing versions are tracked.
- Failed processing does not corrupt completed consultations.

## Phase 9 — Reports and supporting business services

**Objective:** Complete customer-facing backend capabilities.

Tasks:

- Report templates.
- PDF generation.
- Report versioning.
- Secure document access.
- Notifications.
- Notification preferences.
- Subscriptions.
- Commissions.
- Admin workflows.
- Business analytics.

Deliverables:

- Reports module.
- Documents module.
- Notification module.
- Supporting business modules.
- Admin APIs.

Acceptance criteria:

- Reports are securely accessible.
- Notification failures are recoverable.
- Financial calculations are auditable.
- Administrative actions are logged.

## Phase 10 — Testing, deployment and production readiness

**Objective:** Validate and deploy the complete backend.

Tasks:

- Full integration testing.
- Security testing.
- Booking concurrency testing.
- Payment recovery testing.
- AI pipeline testing.
- Load testing.
- Database performance optimization.
- Free-tier provider validation.
- Docker configuration.
- CI/CD configuration.
- Deployment.
- Monitoring.
- Backup and restoration.
- Production runbooks.

Deliverables:

- Deployed backend.
- Deployment documentation.
- Test reports.
- Load test report.
- Backup and restore procedure.
- Production readiness checklist.

Acceptance criteria:

- Deployment uses eligible free-tier infrastructure.
- Secrets are not committed.
- Health and readiness checks work.
- Critical workflows pass integration tests.
- Defined load tests meet their measured acceptance criteria.
- Database restoration has been tested.
- Operational limitations are documented.

---

# 16\. Dependency Order

The following order captures important implementation dependencies:

``` mermaid
flowchart TD
    P0[Phase 0: Requirements]
    P1[Phase 1: Architecture]
    P2[Phase 2: Database]
    P3[Phase 3: Authentication]
    P4[Phase 4: User Management]
    P5[Phase 5: Booking]
    P6[Phase 6: Payments]
    P7[Phase 7: Consultations]
    P8[Phase 8: AI Intelligence]
    P9[Phase 9: Reports and Supporting Services]
    P10[Phase 10: Production Readiness]

    P0 --> P1
    P1 --> P2
    P2 --> P3
    P3 --> P4
    P4 --> P5
    P5 --> P6
    P6 --> P7
    P7 --> P8
    P8 --> P9
    P9 --> P10
```

Some supporting work, such as test infrastructure and observability, should be established early and improved continuously rather than postponed until Phase 10.

---

# 17\. Repository Management

The new repository is independent of the existing ASTRA project.

Proposed root structure:

``` text
astra-backend/
├── src/
├── prisma/
├── tests/
├── docs/
│   ├── architecture/
│   ├── database/
│   ├── api/
│   ├── security/
│   ├── deployment/
│   └── decisions/
├── scripts/
├── docker/
├── .github/
│   └── workflows/
├── .env.example
├── .gitignore
├── Dockerfile
├── docker-compose.yml
├── package.json
└── README.md
```

Only create directories and files when they are required by the current implementation phase.

## 17.1 Existing project policy

The old ASTRA repository is reference material only.

Rules:

- Do not delete the old project.
- Do not modify its backend as part of this rebuild.
- Inspect its workflows and business requirements.
- Verify existing implementation claims before reusing them.
- Reimplement functionality cleanly when necessary.
- Do not import its Prisma schema blindly.
- Do not introduce dependencies on the old repository at runtime.

## 17.2 Git policy

- Use Git from the beginning.
- Commit completed phases separately.
- Use meaningful commit messages.
- Never commit `.env` files or secrets.
- Review migrations before committing.
- Keep generated files and build artifacts out of source control where appropriate.
- Tag stable milestones.

---

# 18\. Definition of Done

A feature is not complete merely because its source file exists.

A feature can be marked **IMPLEMENTED AND VERIFIED** only when:

1. Its business requirement is documented.
2. Its implementation exists.
3. Its database changes are migrated.
4. Its authorization requirements are tested.
5. Its success path works.
6. Its failure and recovery paths are tested where relevant.
7. Its logs and operational behaviour are appropriate.
8. Its integration tests pass.
9. Its documentation is updated.

Use these implementation statuses:

| Status | Meaning |
| --- | --- |
| IMPLEMENTED AND VERIFIED | Implemented and supported by successful relevant tests or verification |
| IMPLEMENTED BUT NOT VERIFIED | Code exists but sufficient verification is missing |
| PARTIALLY IMPLEMENTED | Some required behaviour exists, but the feature is incomplete |
| NOT IMPLEMENTED | No usable implementation exists |
| BLOCKED | Cannot proceed because a dependency or decision is unresolved |

Do not claim tests passed unless they were actually run.

---

# 19\. Architecture Decision Change Policy

Major decisions must be documented in:

`docs/architecture/decisions/`

Each decision record should contain:

- Decision title.
- Date.
- Context.
- Considered alternatives.
- Selected approach.
- Reasons.
- Consequences.
- Revisit conditions.

Do not change architecture simply because a different technology is popular.

A change must solve a documented problem or satisfy a measurable requirement.

---

# 20\. Project Success Criteria

ASTRA's backend will be considered ready for its initial production release when:

- Authentication and authorization are secure.
- Customer and astrologer management works.
- Services and availability work correctly.
- Booking concurrency is safe.
- Payments and refunds are reliable.
- Webhook processing is idempotent.
- Consultations and meetings can be managed.
- Recording ingestion is secure.
- AI transcription and processing are recoverable.
- Consultation intelligence has traceable provenance.
- Reports are securely stored and accessible.
- Background jobs are monitored.
- Database backups and restoration are verified.
- The application passes its defined load and security tests.
- Deployment is documented and uses eligible free-tier services.
- Operational limitations are explicitly documented.

The one-year goal is to support 10,000 registered users without prematurely introducing distributed-system complexity.

---

# 21\. Immediate Next Steps

The project must follow this sequence:

1. Create the separate `astra-backend` repository.
2. Keep the existing ASTRA repository untouched.
3. Inspect the old repository as a source of business requirements.
4. Complete Phase 0.
5. Finalize Phase 1 architecture.
6. Design and review the database in Phase 2.
7. Begin backend implementation only after the foundation and database decisions are approved.

**Do not start implementing every module immediately.** Establish the requirements, architecture, and data model first. This prevents avoidable rewrites and inconsistent database decisions.

---

# Final Project Principle

ASTRA will be built as a clean, secure, modular and cost-conscious backend.

The priority is not to use the maximum number of technologies. The priority is to build a system with correct business logic, reliable financial transactions, secure consultation data, recoverable AI processing, and a database that can support the product as it grows.

**Build correctly. Verify every phase. Scale when measurements justify it.**
