-- CreateEnum
CREATE TYPE "Role" AS ENUM ('CUSTOMER', 'ASTROLOGER', 'ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DELETION_PENDING', 'DELETED');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('CUSTOMER', 'ASTROLOGER', 'ADMIN', 'SYSTEM');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'AWAITING_COMPLETION', 'COMPLETED', 'NO_SHOW_REPORTED', 'DISPUTED', 'NO_SHOW_CUSTOMER', 'NO_SHOW_ASTROLOGER', 'EXPIRED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_ASTROLOGER', 'CANCELLED_BY_ADMIN');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('RAZORPAY', 'PACK_CREDIT');

-- CreateEnum
CREATE TYPE "NoShowParty" AS ENUM ('CUSTOMER', 'ASTROLOGER');

-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('BOOKING', 'PACK');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CREATED', 'CAPTURED', 'FAILED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "RefundReason" AS ENUM ('CUSTOMER_TIER', 'ASTROLOGER_CANCEL', 'NO_SHOW', 'LATE_CAPTURE', 'ADMIN_OVERRIDE');

-- CreateEnum
CREATE TYPE "PackPurchaseStatus" AS ENUM ('PENDING_PAYMENT', 'PAID', 'ABANDONED');

-- CreateEnum
CREATE TYPE "CreditEntryType" AS ENUM ('GRANTED', 'USED', 'RETURNED', 'LAPSED', 'ADJUSTED');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'DISPATCHED', 'FAILED');

-- CreateEnum
CREATE TYPE "ConsentScope" AS ENUM ('TRANSCRIPTION', 'AI_PROCESSING', 'OWNER_AGREEMENT');

-- CreateEnum
CREATE TYPE "ConsultationStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'ENDED');

-- CreateEnum
CREATE TYPE "TranscriptStatus" AS ENUM ('NONE', 'COLLECTING', 'MERGED', 'NO_TRANSCRIPT', 'DELETED');

-- CreateEnum
CREATE TYPE "SpeakerRole" AS ENUM ('CUSTOMER', 'ASTROLOGER');

-- CreateEnum
CREATE TYPE "AIJobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'WAITING_QUOTA', 'SKIPPED_NO_CONSENT');

-- CreateEnum
CREATE TYPE "InsightSource" AS ENUM ('AI_GENERATED', 'CUSTOMER_PROVIDED');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('DRAFT', 'APPROVED', 'RELEASED');

-- CreateEnum
CREATE TYPE "ObjectPurpose" AS ENUM ('REPORT_PDF', 'ASTROLOGER_PHOTO');

-- CreateEnum
CREATE TYPE "UploadStatus" AS ENUM ('PENDING', 'UPLOADED', 'FAILED', 'DELETED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL', 'IN_APP');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'DEFERRED_QUOTA');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "googleSub" TEXT,
    "email" TEXT,
    "displayName" TEXT,
    "avatarUrl" TEXT,
    "phone" TEXT,
    "role" "Role" NOT NULL DEFAULT 'CUSTOMER',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "suspendedReason" TEXT,
    "deletionRequestedAt" TIMESTAMPTZ,
    "anonymisedAt" TIMESTAMPTZ,
    "lastLoginAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oauth_states" (
    "id" UUID NOT NULL,
    "stateHash" TEXT NOT NULL,
    "codeVerifierEncrypted" TEXT NOT NULL,
    "redirectPath" TEXT,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "consumedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "lastUsedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ,
    "revokeReason" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "rotatedAt" TIMESTAMPTZ,
    "revokedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "google_credentials" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "accessTokenEncrypted" TEXT,
    "refreshTokenEncrypted" TEXT NOT NULL,
    "scopes" TEXT[],
    "accessTokenExpiresAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "google_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_audit_logs" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "event" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "birth_charts" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "dateOfBirth" DATE NOT NULL,
    "timeOfBirth" TIME(0),
    "birthTimeUnknown" BOOLEAN NOT NULL DEFAULT false,
    "placeText" TEXT NOT NULL,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "placeTimezone" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "birth_charts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "astrologer_profiles" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "bio" TEXT,
    "languages" TEXT[],
    "photoObjectId" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "astrologer_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_configs" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "slotTimes" JSONB NOT NULL,
    "windowStartDays" INTEGER NOT NULL DEFAULT 2,
    "windowEndDays" INTEGER NOT NULL DEFAULT 30,
    "holdMinutes" INTEGER NOT NULL DEFAULT 10,
    "rescheduleMinHours" INTEGER NOT NULL DEFAULT 24,
    "refundPolicy" JSONB NOT NULL,
    "sessionPricePaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "reminderOffsetMinutes" INTEGER NOT NULL DEFAULT 60,
    "reason" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "slot_blocks" (
    "id" UUID NOT NULL,
    "blockDate" DATE NOT NULL,
    "slotStart" TEXT,
    "note" TEXT,
    "createdById" UUID NOT NULL,
    "removedAt" TIMESTAMPTZ,
    "removedById" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "slot_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "chartId" UUID,
    "chartSnapshot" JSONB,
    "startsAt" TIMESTAMPTZ NOT NULL,
    "endsAt" TIMESTAMPTZ NOT NULL,
    "status" "BookingStatus" NOT NULL,
    "holdExpiresAt" TIMESTAMPTZ,
    "paymentMethod" "PaymentMethod" NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "configVersion" INTEGER NOT NULL,
    "rescheduleCount" INTEGER NOT NULL DEFAULT 0,
    "proposedStartsAt" TIMESTAMPTZ,
    "proposedEndsAt" TIMESTAMPTZ,
    "proposalExpiresAt" TIMESTAMPTZ,
    "proposedById" UUID,
    "noShowParty" "NoShowParty",
    "noShowReportedAt" TIMESTAMPTZ,
    "noShowReportedById" UUID,
    "noShowNote" TEXT,
    "disputedAt" TIMESTAMPTZ,
    "disputeReason" TEXT,
    "confirmedAt" TIMESTAMPTZ,
    "expiredAt" TIMESTAMPTZ,
    "cancelledAt" TIMESTAMPTZ,
    "cancellationReason" TEXT,
    "completedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_status_history" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "fromStatus" "BookingStatus",
    "toStatus" "BookingStatus" NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "actorId" UUID,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "purpose" "PaymentPurpose" NOT NULL,
    "bookingId" UUID,
    "packPurchaseId" UUID,
    "customerId" UUID NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "amountMismatch" BOOLEAN NOT NULL DEFAULT false,
    "razorpayOrderId" TEXT NOT NULL,
    "razorpayPaymentId" TEXT,
    "feePaise" INTEGER,
    "feeTaxPaise" INTEGER,
    "taxPaise" INTEGER,
    "capturedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_attempts" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "razorpayPaymentId" TEXT,
    "status" TEXT NOT NULL,
    "errorCode" TEXT,
    "errorReason" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "entityId" TEXT,
    "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ,
    "processingError" TEXT,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "bookingId" UUID,
    "amountPaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "RefundStatus" NOT NULL DEFAULT 'PENDING',
    "reason" "RefundReason" NOT NULL,
    "policyTier" TEXT,
    "hoursBeforeStart" DECIMAL(8,2),
    "percent" INTEGER,
    "grossPaise" INTEGER,
    "feeDeductedPaise" INTEGER,
    "idempotencyKey" TEXT NOT NULL,
    "razorpayRefundId" TEXT,
    "requestedById" UUID,
    "adminNote" TEXT,
    "failureReason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "processedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "packs" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sessionCount" INTEGER NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "packs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pack_purchases" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "packId" UUID NOT NULL,
    "sessionCountSnapshot" INTEGER NOT NULL,
    "pricePaiseSnapshot" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PackPurchaseStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "paidAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "pack_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_balances" (
    "customerId" UUID NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_balances_pkey" PRIMARY KEY ("customerId")
);

-- CreateTable
CREATE TABLE "credit_ledger_entries" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "type" "CreditEntryType" NOT NULL,
    "delta" INTEGER NOT NULL,
    "packPurchaseId" UUID,
    "bookingId" UUID,
    "reason" TEXT,
    "actorId" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "eventType" TEXT NOT NULL,
    "aggregateType" TEXT NOT NULL,
    "aggregateId" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatchedAt" TIMESTAMPTZ,
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consultations" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "status" "ConsultationStatus" NOT NULL DEFAULT 'SCHEDULED',
    "calendarEventId" TEXT,
    "meetJoinUrl" TEXT,
    "meetCreatedAt" TIMESTAMPTZ,
    "startedAt" TIMESTAMPTZ,
    "endedAt" TIMESTAMPTZ,
    "transcriptStatus" "TranscriptStatus" NOT NULL DEFAULT 'NONE',
    "mergedTranscript" TEXT,
    "transcriptExpiresAt" TIMESTAMPTZ,
    "transcriptDeletedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "consultations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "bookingId" UUID,
    "scope" "ConsentScope" NOT NULL,
    "textVersion" TEXT NOT NULL,
    "givenAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMPTZ,
    "ip" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transcript_segments" (
    "id" UUID NOT NULL,
    "consultationId" UUID NOT NULL,
    "speakerRole" "SpeakerRole" NOT NULL,
    "sequence" INTEGER NOT NULL,
    "startMs" INTEGER NOT NULL,
    "endMs" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "language" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcript_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_processing_jobs" (
    "id" UUID NOT NULL,
    "consultationId" UUID NOT NULL,
    "status" "AIJobStatus" NOT NULL DEFAULT 'QUEUED',
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "processingVersion" TEXT NOT NULL,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failureReason" TEXT,
    "nextAttemptAt" TIMESTAMPTZ,
    "startedAt" TIMESTAMPTZ,
    "finishedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_processing_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consultation_summaries" (
    "id" UUID NOT NULL,
    "consultationId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "aiJobId" UUID,
    "processingVersion" TEXT NOT NULL,
    "summaryText" TEXT NOT NULL,
    "customerDeletedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consultation_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consultation_insights" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "consultationId" UUID,
    "aiJobId" UUID,
    "source" "InsightSource" NOT NULL,
    "category" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "processingVersion" TEXT,
    "customerDeletedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consultation_insights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "consultationId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'DRAFT',
    "content" JSONB NOT NULL,
    "pdfObjectId" UUID,
    "approvedById" UUID,
    "approvedAt" TIMESTAMPTZ,
    "releasedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stored_objects" (
    "id" UUID NOT NULL,
    "bucket" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "purpose" "ObjectPurpose" NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER,
    "checksumSha256" TEXT,
    "ownerId" UUID,
    "uploadStatus" "UploadStatus" NOT NULL DEFAULT 'PENDING',
    "retentionUntil" TIMESTAMPTZ,
    "deletedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_objects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_access_logs" (
    "id" UUID NOT NULL,
    "objectId" UUID NOT NULL,
    "userId" UUID,
    "action" TEXT NOT NULL,
    "ip" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_access_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "customerId" UUID,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "hiddenAt" TIMESTAMPTZ,
    "hiddenById" UUID,
    "hiddenReason" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_reports" (
    "id" UUID NOT NULL,
    "reviewId" UUID NOT NULL,
    "reporterId" UUID,
    "reason" TEXT NOT NULL,
    "resolvedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "data" JSONB,
    "readAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "recipientId" UUID NOT NULL,
    "templateKey" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextAttemptAt" TIMESTAMPTZ,
    "sentAt" TIMESTAMPTZ,
    "providerMessageId" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_actions" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_googleSub_key" ON "users"("googleSub");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_states_stateHash_key" ON "oauth_states"("stateHash");

-- CreateIndex
CREATE INDEX "oauth_states_expiresAt_idx" ON "oauth_states"("expiresAt");

-- CreateIndex
CREATE INDEX "sessions_userId_revokedAt_idx" ON "sessions"("userId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_tokenHash_key" ON "refresh_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "refresh_tokens_sessionId_idx" ON "refresh_tokens"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "google_credentials_userId_key" ON "google_credentials"("userId");

-- CreateIndex
CREATE INDEX "security_audit_logs_userId_createdAt_idx" ON "security_audit_logs"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "security_audit_logs_event_createdAt_idx" ON "security_audit_logs"("event", "createdAt");

-- CreateIndex
CREATE INDEX "birth_charts_customerId_idx" ON "birth_charts"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "astrologer_profiles_userId_key" ON "astrologer_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "astrologer_profiles_photoObjectId_key" ON "astrologer_profiles"("photoObjectId");

-- CreateIndex
CREATE UNIQUE INDEX "admin_configs_version_key" ON "admin_configs"("version");

-- CreateIndex
CREATE INDEX "slot_blocks_blockDate_idx" ON "slot_blocks"("blockDate");

-- CreateIndex
CREATE INDEX "bookings_customerId_startsAt_idx" ON "bookings"("customerId", "startsAt" DESC);

-- CreateIndex
CREATE INDEX "bookings_status_holdExpiresAt_idx" ON "bookings"("status", "holdExpiresAt");

-- CreateIndex
CREATE INDEX "bookings_status_endsAt_idx" ON "bookings"("status", "endsAt");

-- CreateIndex
CREATE INDEX "bookings_startsAt_idx" ON "bookings"("startsAt");

-- CreateIndex
CREATE INDEX "booking_status_history_bookingId_createdAt_idx" ON "booking_status_history"("bookingId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "payments_bookingId_key" ON "payments"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_packPurchaseId_key" ON "payments"("packPurchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_razorpayOrderId_key" ON "payments"("razorpayOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_razorpayPaymentId_key" ON "payments"("razorpayPaymentId");

-- CreateIndex
CREATE INDEX "payments_status_createdAt_idx" ON "payments"("status", "createdAt");

-- CreateIndex
CREATE INDEX "payments_customerId_createdAt_idx" ON "payments"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "payment_attempts_paymentId_idx" ON "payment_attempts"("paymentId");

-- CreateIndex
CREATE INDEX "webhook_events_processedAt_idx" ON "webhook_events"("processedAt");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_provider_eventId_key" ON "webhook_events"("provider", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_idempotencyKey_key" ON "refunds"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_razorpayRefundId_key" ON "refunds"("razorpayRefundId");

-- CreateIndex
CREATE INDEX "refunds_paymentId_idx" ON "refunds"("paymentId");

-- CreateIndex
CREATE INDEX "refunds_status_updatedAt_idx" ON "refunds"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "pack_purchases_customerId_createdAt_idx" ON "pack_purchases"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "credit_ledger_entries_customerId_createdAt_idx" ON "credit_ledger_entries"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "outbox_events_status_availableAt_idx" ON "outbox_events"("status", "availableAt");

-- CreateIndex
CREATE INDEX "outbox_events_aggregateType_aggregateId_idx" ON "outbox_events"("aggregateType", "aggregateId");

-- CreateIndex
CREATE UNIQUE INDEX "consultations_bookingId_key" ON "consultations"("bookingId");

-- CreateIndex
CREATE INDEX "consultations_transcriptStatus_transcriptExpiresAt_idx" ON "consultations"("transcriptStatus", "transcriptExpiresAt");

-- CreateIndex
CREATE INDEX "consent_records_userId_idx" ON "consent_records"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "consent_records_bookingId_userId_scope_key" ON "consent_records"("bookingId", "userId", "scope");

-- CreateIndex
CREATE UNIQUE INDEX "transcript_segments_consultationId_speakerRole_sequence_key" ON "transcript_segments"("consultationId", "speakerRole", "sequence");

-- CreateIndex
CREATE INDEX "ai_processing_jobs_consultationId_idx" ON "ai_processing_jobs"("consultationId");

-- CreateIndex
CREATE INDEX "ai_processing_jobs_status_nextAttemptAt_idx" ON "ai_processing_jobs"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "consultation_summaries_customerId_createdAt_idx" ON "consultation_summaries"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "consultation_summaries_consultationId_idx" ON "consultation_summaries"("consultationId");

-- CreateIndex
CREATE INDEX "consultation_insights_customerId_createdAt_idx" ON "consultation_insights"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "reports_pdfObjectId_key" ON "reports"("pdfObjectId");

-- CreateIndex
CREATE UNIQUE INDEX "reports_consultationId_version_key" ON "reports"("consultationId", "version");

-- CreateIndex
CREATE INDEX "stored_objects_uploadStatus_retentionUntil_idx" ON "stored_objects"("uploadStatus", "retentionUntil");

-- CreateIndex
CREATE UNIQUE INDEX "stored_objects_bucket_objectKey_key" ON "stored_objects"("bucket", "objectKey");

-- CreateIndex
CREATE INDEX "document_access_logs_objectId_createdAt_idx" ON "document_access_logs"("objectId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_bookingId_key" ON "reviews"("bookingId");

-- CreateIndex
CREATE INDEX "reviews_hiddenAt_createdAt_idx" ON "reviews"("hiddenAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "review_reports_reviewId_reporterId_key" ON "review_reports"("reviewId", "reporterId");

-- CreateIndex
CREATE INDEX "notifications_userId_createdAt_idx" ON "notifications"("userId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_idempotencyKey_key" ON "notification_deliveries"("idempotencyKey");

-- CreateIndex
CREATE INDEX "notification_deliveries_status_nextAttemptAt_idx" ON "notification_deliveries"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "admin_actions_targetType_targetId_idx" ON "admin_actions"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "admin_actions_createdAt_idx" ON "admin_actions"("createdAt");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "google_credentials" ADD CONSTRAINT "google_credentials_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_audit_logs" ADD CONSTRAINT "security_audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "birth_charts" ADD CONSTRAINT "birth_charts_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "astrologer_profiles" ADD CONSTRAINT "astrologer_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "astrologer_profiles" ADD CONSTRAINT "astrologer_profiles_photoObjectId_fkey" FOREIGN KEY ("photoObjectId") REFERENCES "stored_objects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_configs" ADD CONSTRAINT "admin_configs_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "slot_blocks" ADD CONSTRAINT "slot_blocks_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "slot_blocks" ADD CONSTRAINT "slot_blocks_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_chartId_fkey" FOREIGN KEY ("chartId") REFERENCES "birth_charts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_configVersion_fkey" FOREIGN KEY ("configVersion") REFERENCES "admin_configs"("version") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_proposedById_fkey" FOREIGN KEY ("proposedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_status_history" ADD CONSTRAINT "booking_status_history_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_status_history" ADD CONSTRAINT "booking_status_history_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_packPurchaseId_fkey" FOREIGN KEY ("packPurchaseId") REFERENCES "pack_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pack_purchases" ADD CONSTRAINT "pack_purchases_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pack_purchases" ADD CONSTRAINT "pack_purchases_packId_fkey" FOREIGN KEY ("packId") REFERENCES "packs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_balances" ADD CONSTRAINT "credit_balances_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_packPurchaseId_fkey" FOREIGN KEY ("packPurchaseId") REFERENCES "pack_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultations" ADD CONSTRAINT "consultations_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transcript_segments" ADD CONSTRAINT "transcript_segments_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "consultations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_processing_jobs" ADD CONSTRAINT "ai_processing_jobs_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "consultations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_summaries" ADD CONSTRAINT "consultation_summaries_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "consultations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_summaries" ADD CONSTRAINT "consultation_summaries_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_summaries" ADD CONSTRAINT "consultation_summaries_aiJobId_fkey" FOREIGN KEY ("aiJobId") REFERENCES "ai_processing_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_insights" ADD CONSTRAINT "consultation_insights_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_insights" ADD CONSTRAINT "consultation_insights_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "consultations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consultation_insights" ADD CONSTRAINT "consultation_insights_aiJobId_fkey" FOREIGN KEY ("aiJobId") REFERENCES "ai_processing_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "consultations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_pdfObjectId_fkey" FOREIGN KEY ("pdfObjectId") REFERENCES "stored_objects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_objects" ADD CONSTRAINT "stored_objects_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_access_logs" ADD CONSTRAINT "document_access_logs_objectId_fkey" FOREIGN KEY ("objectId") REFERENCES "stored_objects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_access_logs" ADD CONSTRAINT "document_access_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_hiddenById_fkey" FOREIGN KEY ("hiddenById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ═══════════════════════════════════════════════════════════════════════
-- Hand-written database invariants (not expressible in schema.prisma).
-- Every object below is listed in docs/database/DATA-DICTIONARY.md §Raw
-- constraints. Do not drop them in later migrations without an ADR.
-- ═══════════════════════════════════════════════════════════════════════

-- ── users ──
ALTER TABLE "users" ADD CONSTRAINT "users_email_lowercase" CHECK ("email" IS NULL OR "email" = lower("email"));

-- ── birth_charts ──
ALTER TABLE "birth_charts"
  ADD CONSTRAINT "birth_charts_time_matches_unknown_flag" CHECK (("birthTimeUnknown" AND "timeOfBirth" IS NULL) OR (NOT "birthTimeUnknown" AND "timeOfBirth" IS NOT NULL)),
  ADD CONSTRAINT "birth_charts_latitude_range" CHECK ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90),
  ADD CONSTRAINT "birth_charts_longitude_range" CHECK ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180);

-- ── admin_configs ──
ALTER TABLE "admin_configs"
  ADD CONSTRAINT "admin_configs_version_positive" CHECK ("version" > 0),
  ADD CONSTRAINT "admin_configs_window_valid" CHECK ("windowStartDays" >= 0 AND "windowEndDays" > "windowStartDays"),
  ADD CONSTRAINT "admin_configs_hold_positive" CHECK ("holdMinutes" > 0),
  ADD CONSTRAINT "admin_configs_reschedule_hours_nonneg" CHECK ("rescheduleMinHours" >= 0),
  ADD CONSTRAINT "admin_configs_reminder_nonneg" CHECK ("reminderOffsetMinutes" >= 0),
  ADD CONSTRAINT "admin_configs_price_nonneg" CHECK ("sessionPricePaise" >= 0),
  ADD CONSTRAINT "admin_configs_currency_code" CHECK ("currency" ~ '^[A-Z]{3}$');

-- ── slot_blocks: one active whole-day block per date, one active block per slot ──
ALTER TABLE "slot_blocks" ADD CONSTRAINT "slot_blocks_slot_start_format" CHECK ("slotStart" IS NULL OR "slotStart" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
CREATE UNIQUE INDEX "slot_blocks_active_day_key" ON "slot_blocks" ("blockDate") WHERE "slotStart" IS NULL AND "removedAt" IS NULL;
CREATE UNIQUE INDEX "slot_blocks_active_slot_key" ON "slot_blocks" ("blockDate", "slotStart") WHERE "slotStart" IS NOT NULL AND "removedAt" IS NULL;

-- ── bookings ──
ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_time_order" CHECK ("endsAt" > "startsAt"),
  ADD CONSTRAINT "bookings_price_nonneg" CHECK ("pricePaise" >= 0),
  ADD CONSTRAINT "bookings_currency_code" CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "bookings_reschedule_count_nonneg" CHECK ("rescheduleCount" >= 0),
  ADD CONSTRAINT "bookings_hold_when_pending" CHECK ("status" <> 'PENDING_PAYMENT' OR "holdExpiresAt" IS NOT NULL),
  ADD CONSTRAINT "bookings_proposal_complete" CHECK (
    ("proposedStartsAt" IS NULL AND "proposedEndsAt" IS NULL AND "proposalExpiresAt" IS NULL)
    OR ("proposedStartsAt" IS NOT NULL AND "proposedEndsAt" > "proposedStartsAt" AND "proposalExpiresAt" IS NOT NULL)),
  ADD CONSTRAINT "bookings_no_show_complete" CHECK (("noShowParty" IS NULL) = ("noShowReportedAt" IS NULL));

-- ADR 0005: no two active bookings overlap, and no booking overlaps an open
-- reschedule proposal (the proposed slot is held). Single astrologer, so the
-- time range alone is the key; btree_gist is not needed.
ALTER TABLE "bookings" ADD CONSTRAINT "booking_no_overlap" EXCLUDE USING gist (
  (tstzmultirange(
     tstzrange("startsAt", "endsAt", '[)'),
     CASE WHEN "proposedStartsAt" IS NULL THEN 'empty'::tstzrange
          ELSE tstzrange("proposedStartsAt", "proposedEndsAt", '[)') END)) WITH &&
) WHERE ("status" NOT IN ('EXPIRED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_ASTROLOGER', 'CANCELLED_BY_ADMIN'));

-- ── payments ──
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_positive" CHECK ("amountPaise" > 0),
  ADD CONSTRAINT "payments_fees_nonneg" CHECK (coalesce("feePaise", 0) >= 0 AND coalesce("feeTaxPaise", 0) >= 0 AND coalesce("taxPaise", 0) >= 0),
  ADD CONSTRAINT "payments_currency_code" CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "payments_purpose_target" CHECK (
    ("purpose" = 'BOOKING' AND "bookingId" IS NOT NULL AND "packPurchaseId" IS NULL)
    OR ("purpose" = 'PACK' AND "packPurchaseId" IS NOT NULL AND "bookingId" IS NULL)),
  ADD CONSTRAINT "payments_captured_has_provider_id" CHECK ("status" <> 'CAPTURED' OR ("razorpayPaymentId" IS NOT NULL AND "capturedAt" IS NOT NULL));

-- ── refunds ──
ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_amount_positive" CHECK ("amountPaise" > 0),
  ADD CONSTRAINT "refunds_snapshot_nonneg" CHECK (coalesce("grossPaise", 0) >= 0 AND coalesce("feeDeductedPaise", 0) >= 0),
  ADD CONSTRAINT "refunds_percent_range" CHECK ("percent" IS NULL OR "percent" BETWEEN 0 AND 100),
  ADD CONSTRAINT "refunds_attempts_nonneg" CHECK ("attempts" >= 0),
  ADD CONSTRAINT "refunds_currency_code" CHECK ("currency" ~ '^[A-Z]{3}$');

-- The sum of non-failed refunds of a payment never exceeds its captured
-- amount. The payment row is locked so concurrent refunds are serialised.
-- The constraint name is also in the message text because the Prisma pg
-- adapter does not pass the CONSTRAINT field through (src/database/errors.js).
CREATE FUNCTION "refunds_total_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p RECORD;
  other_total BIGINT;
BEGIN
  SELECT "amountPaise", "status", "bookingId" INTO p FROM "payments" WHERE "id" = NEW."paymentId" FOR UPDATE;
  IF p."status" <> 'CAPTURED' THEN
    RAISE EXCEPTION 'new row for relation "refunds" violates check constraint "refunds_payment_captured"' USING ERRCODE = '23514', CONSTRAINT = 'refunds_payment_captured', DETAIL = 'refund requires a captured payment';
  END IF;
  IF NEW."bookingId" IS NOT NULL AND NEW."bookingId" IS DISTINCT FROM p."bookingId" THEN
    RAISE EXCEPTION 'new row for relation "refunds" violates check constraint "refunds_booking_matches_payment"' USING ERRCODE = '23514', CONSTRAINT = 'refunds_booking_matches_payment', DETAIL = 'refund booking does not match payment booking';
  END IF;
  IF NEW."status" = 'FAILED' THEN
    RETURN NEW;
  END IF;
  SELECT coalesce(sum("amountPaise"), 0) INTO other_total FROM "refunds"
   WHERE "paymentId" = NEW."paymentId" AND "status" <> 'FAILED' AND "id" <> NEW."id";
  IF other_total + NEW."amountPaise" > p."amountPaise" THEN
    RAISE EXCEPTION 'new row for relation "refunds" violates check constraint "refunds_total_within_captured"' USING ERRCODE = '23514', CONSTRAINT = 'refunds_total_within_captured', DETAIL = 'refund total exceeds captured amount';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "refunds_total_guard" BEFORE INSERT OR UPDATE OF "amountPaise", "status", "paymentId", "bookingId" ON "refunds"
  FOR EACH ROW EXECUTE FUNCTION "refunds_total_guard"();

-- ── packs ──
ALTER TABLE "packs"
  ADD CONSTRAINT "packs_session_count_positive" CHECK ("sessionCount" > 0),
  ADD CONSTRAINT "packs_price_nonneg" CHECK ("pricePaise" >= 0),
  ADD CONSTRAINT "packs_currency_code" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "pack_purchases"
  ADD CONSTRAINT "pack_purchases_snapshot_valid" CHECK ("sessionCountSnapshot" > 0 AND "pricePaiseSnapshot" >= 0),
  ADD CONSTRAINT "pack_purchases_currency_code" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "credit_balances" ADD CONSTRAINT "credit_balances_nonneg" CHECK ("balance" >= 0);
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_delta_matches_type" CHECK (
  ("type" = 'GRANTED' AND "delta" > 0 AND "packPurchaseId" IS NOT NULL)
  OR ("type" = 'USED' AND "delta" < 0 AND "bookingId" IS NOT NULL)
  OR ("type" = 'RETURNED' AND "delta" > 0 AND "bookingId" IS NOT NULL)
  OR ("type" = 'LAPSED' AND "delta" < 0)
  OR ("type" = 'ADJUSTED' AND "delta" <> 0 AND "actorId" IS NOT NULL));
CREATE UNIQUE INDEX "credit_ledger_one_grant_per_purchase" ON "credit_ledger_entries" ("packPurchaseId") WHERE "type" = 'GRANTED';
CREATE UNIQUE INDEX "credit_ledger_one_use_per_booking" ON "credit_ledger_entries" ("bookingId") WHERE "type" = 'USED';
CREATE UNIQUE INDEX "credit_ledger_one_return_per_booking" ON "credit_ledger_entries" ("bookingId") WHERE "type" = 'RETURNED';

-- The ledger is append-only and is the only writer of credit_balances. The
-- balance CHECK (>= 0) settles a race for the last credit: the second
-- spender's insert fails with 23514 and its transaction rolls back.
-- The row is created at zero first, then updated: INSERT ... ON CONFLICT would
-- evaluate the CHECK on the proposed row (balance = delta < 0) and reject every
-- spend. The UPDATE takes a row lock, so concurrent spends are serialised.
CREATE FUNCTION "credit_ledger_apply"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "credit_balances" ("customerId", "balance", "updatedAt")
  VALUES (NEW."customerId", 0, now())
  ON CONFLICT ("customerId") DO NOTHING;
  UPDATE "credit_balances" SET "balance" = "balance" + NEW."delta", "updatedAt" = now()
   WHERE "customerId" = NEW."customerId";
  RETURN NULL;
END $$;
CREATE TRIGGER "credit_ledger_apply" AFTER INSERT ON "credit_ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "credit_ledger_apply"();

CREATE FUNCTION "credit_ledger_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'credit_ledger_entries is append-only' USING ERRCODE = '55000';
END $$;
CREATE TRIGGER "credit_ledger_append_only" BEFORE UPDATE OR DELETE ON "credit_ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "credit_ledger_append_only"();

-- ── outbox ──
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_attempts_nonneg" CHECK ("attempts" >= 0);

-- ── consultations ──
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_booking_scope" CHECK (("scope" = 'OWNER_AGREEMENT') = ("bookingId" IS NULL));
CREATE UNIQUE INDEX "consent_owner_agreement_key" ON "consent_records" ("userId", "scope") WHERE "bookingId" IS NULL;
ALTER TABLE "transcript_segments"
  ADD CONSTRAINT "transcript_segments_times_valid" CHECK ("startMs" >= 0 AND "endMs" >= "startMs"),
  ADD CONSTRAINT "transcript_segments_sequence_nonneg" CHECK ("sequence" >= 0);
ALTER TABLE "ai_processing_jobs" ADD CONSTRAINT "ai_jobs_counts_nonneg" CHECK ("attempts" >= 0 AND coalesce("inputTokens", 0) >= 0 AND coalesce("outputTokens", 0) >= 0);

-- ── reports / documents / reviews / notifications ──
ALTER TABLE "reports"
  ADD CONSTRAINT "reports_version_positive" CHECK ("version" >= 1),
  ADD CONSTRAINT "reports_approval_complete" CHECK ("status" = 'DRAFT' OR ("approvedById" IS NOT NULL AND "approvedAt" IS NOT NULL)),
  ADD CONSTRAINT "reports_release_complete" CHECK ("status" <> 'RELEASED' OR ("releasedAt" IS NOT NULL AND "pdfObjectId" IS NOT NULL));
ALTER TABLE "stored_objects" ADD CONSTRAINT "stored_objects_size_nonneg" CHECK ("sizeBytes" IS NULL OR "sizeBytes" >= 0);
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_range" CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_attempts_nonneg" CHECK ("attempts" >= 0);
