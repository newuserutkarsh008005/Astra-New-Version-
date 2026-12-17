-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "serviceDurationMinutes" INTEGER,
ADD COLUMN     "serviceId" UUID,
ADD COLUMN     "serviceName" TEXT;

-- CreateTable
CREATE TABLE "services" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "durationMinutes" INTEGER NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "services_active_idx" ON "services"("active");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written CHECKs (ADR 0016; Prisma does not show these).
ALTER TABLE "services" ADD CONSTRAINT "services_duration_range" CHECK ("durationMinutes" BETWEEN 15 AND 480);
ALTER TABLE "services" ADD CONSTRAINT "services_price_positive" CHECK ("pricePaise" > 0);
ALTER TABLE "services" ADD CONSTRAINT "services_name_not_blank" CHECK (length(btrim("name")) > 0);
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_service_snapshot" CHECK (
  ("serviceId" IS NULL AND "serviceName" IS NULL AND "serviceDurationMinutes" IS NULL)
  OR ("serviceId" IS NOT NULL AND "serviceName" IS NOT NULL AND "serviceDurationMinutes" IS NOT NULL)
);
