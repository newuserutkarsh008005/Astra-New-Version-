# ER diagram

Generated from `prisma/schema.prisma` (2026-12-13). Only key columns are shown; see
[DATA-DICTIONARY.md](DATA-DICTIONARY.md) for full columns, delete rules and raw constraints.
The cardinality marker on the child side is `o{` (zero or more) or `o|` (zero or one, when the FK is unique).

```mermaid
erDiagram
    User ||--o{ Session : "userId (Cascade)"
    Session ||--o{ RefreshToken : "sessionId (Cascade)"
    User ||--o| GoogleCredential : "userId (Cascade)"
    User |o--o{ SecurityAuditLog : "userId (SetNull)"
    User ||--o{ BirthChart : "customerId (Restrict)"
    User ||--o| AstrologerProfile : "userId (Restrict)"
    StoredObject |o--o| AstrologerProfile : "photoObjectId (SetNull)"
    User |o--o{ AdminConfig : "createdById (Restrict)"
    User ||--o{ SlotBlock : "createdById (Restrict)"
    User |o--o{ SlotBlock : "removedById (Restrict)"
    User ||--o{ Booking : "customerId (Restrict)"
    BirthChart |o--o{ Booking : "chartId (SetNull)"
    AdminConfig ||--o{ Booking : "configVersion (Restrict)"
    User |o--o{ Booking : "proposedById (Restrict)"
    Booking ||--o{ BookingStatusHistory : "bookingId (Restrict)"
    User |o--o{ BookingStatusHistory : "actorId (Restrict)"
    Booking |o--o| Payment : "bookingId (Restrict)"
    PackPurchase |o--o| Payment : "packPurchaseId (Restrict)"
    User ||--o{ Payment : "customerId (Restrict)"
    Payment ||--o{ PaymentAttempt : "paymentId (Restrict)"
    Payment ||--o{ Refund : "paymentId (Restrict)"
    Booking |o--o{ Refund : "bookingId (Restrict)"
    User |o--o{ Refund : "requestedById (Restrict)"
    User ||--o{ PackPurchase : "customerId (Restrict)"
    Pack ||--o{ PackPurchase : "packId (Restrict)"
    User ||--o{ CreditBalance : "customerId (Restrict)"
    User ||--o{ CreditLedgerEntry : "customerId (Restrict)"
    User |o--o{ CreditLedgerEntry : "actorId (Restrict)"
    PackPurchase |o--o{ CreditLedgerEntry : "packPurchaseId (Restrict)"
    Booking |o--o{ CreditLedgerEntry : "bookingId (Restrict)"
    Booking ||--o| Consultation : "bookingId (Restrict)"
    User ||--o{ ConsentRecord : "userId (Restrict)"
    Booking |o--o{ ConsentRecord : "bookingId (Restrict)"
    Consultation ||--o{ TranscriptSegment : "consultationId (Cascade)"
    Consultation ||--o{ AIProcessingJob : "consultationId (Restrict)"
    Consultation ||--o{ ConsultationSummary : "consultationId (Restrict)"
    User ||--o{ ConsultationSummary : "customerId (Restrict)"
    AIProcessingJob |o--o{ ConsultationSummary : "aiJobId (Restrict)"
    User ||--o{ ConsultationInsight : "customerId (Restrict)"
    Consultation |o--o{ ConsultationInsight : "consultationId (Restrict)"
    AIProcessingJob |o--o{ ConsultationInsight : "aiJobId (Restrict)"
    Consultation ||--o{ Report : "consultationId (Restrict)"
    StoredObject |o--o| Report : "pdfObjectId (Restrict)"
    User |o--o{ Report : "approvedById (Restrict)"
    User |o--o{ StoredObject : "ownerId (Restrict)"
    StoredObject ||--o{ DocumentAccessLog : "objectId (Cascade)"
    User |o--o{ DocumentAccessLog : "userId (SetNull)"
    Booking ||--o| Review : "bookingId (Restrict)"
    User |o--o{ Review : "customerId (SetNull)"
    User |o--o{ Review : "hiddenById (Restrict)"
    Review ||--o{ ReviewReport : "reviewId (Cascade)"
    User |o--o{ ReviewReport : "reporterId (SetNull)"
    User ||--o{ Notification : "userId (Cascade)"
    User ||--o{ NotificationDelivery : "recipientId (Cascade)"
    User ||--o{ AdminAction : "actorId (Restrict)"
    User {
        String id PK
        UserStatus status
    }
    OAuthState {
        String id PK
    }
    Session {
        String id PK
        String userId FK
    }
    RefreshToken {
        String id PK
        String sessionId FK
    }
    GoogleCredential {
        String id PK
        String userId FK
    }
    SecurityAuditLog {
        String id PK
        String userId FK
    }
    BirthChart {
        String id PK
        String customerId FK
    }
    AstrologerProfile {
        String id PK
        String userId FK
        String photoObjectId FK
    }
    AdminConfig {
        String id PK
        String createdById FK
    }
    SlotBlock {
        String id PK
        String createdById FK
        String removedById FK
    }
    Booking {
        String id PK
        String customerId FK
        String chartId FK
        BookingStatus status
        String proposedById FK
        String noShowReportedById FK
    }
    BookingStatusHistory {
        String id PK
        String bookingId FK
        String actorId FK
    }
    Payment {
        String id PK
        String bookingId FK
        String packPurchaseId FK
        String customerId FK
        PaymentStatus status
        String razorpayOrderId FK
        String razorpayPaymentId FK
    }
    PaymentAttempt {
        String id PK
        String paymentId FK
        String razorpayPaymentId FK
        String status
    }
    WebhookEvent {
        String id PK
        String eventId FK
        String entityId FK
    }
    Refund {
        String id PK
        String paymentId FK
        String bookingId FK
        RefundStatus status
        String razorpayRefundId FK
        String requestedById FK
    }
    Pack {
        String id PK
    }
    PackPurchase {
        String id PK
        String customerId FK
        String packId FK
        PackPurchaseStatus status
    }
    CreditBalance {
        String customerId PK
    }
    CreditLedgerEntry {
        String id PK
        String customerId FK
        String packPurchaseId FK
        String bookingId FK
        String actorId FK
    }
    OutboxEvent {
        String id PK
        String aggregateId FK
        OutboxStatus status
    }
    Consultation {
        String id PK
        String bookingId FK
        ConsultationStatus status
        String calendarEventId FK
    }
    ConsentRecord {
        String id PK
        String userId FK
        String bookingId FK
    }
    TranscriptSegment {
        String id PK
        String consultationId FK
    }
    AIProcessingJob {
        String id PK
        String consultationId FK
        AIJobStatus status
    }
    ConsultationSummary {
        String id PK
        String consultationId FK
        String customerId FK
        String aiJobId FK
    }
    ConsultationInsight {
        String id PK
        String customerId FK
        String consultationId FK
        String aiJobId FK
    }
    Report {
        String id PK
        String consultationId FK
        ReportStatus status
        String pdfObjectId FK
        String approvedById FK
    }
    StoredObject {
        String id PK
        String ownerId FK
    }
    DocumentAccessLog {
        String id PK
        String objectId FK
        String userId FK
    }
    Review {
        String id PK
        String bookingId FK
        String customerId FK
        String hiddenById FK
    }
    ReviewReport {
        String id PK
        String reviewId FK
        String reporterId FK
    }
    Notification {
        String id PK
        String userId FK
    }
    NotificationDelivery {
        String id PK
        String eventId FK
        String recipientId FK
        DeliveryStatus status
        String providerMessageId FK
    }
    AdminAction {
        String id PK
        String actorId FK
        String targetId FK
    }
```
