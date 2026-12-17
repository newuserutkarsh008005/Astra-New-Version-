-- AlterTable
ALTER TABLE "reports" ADD COLUMN     "attachmentObjectId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "reports_attachmentObjectId_key" ON "reports"("attachmentObjectId");

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_attachmentObjectId_fkey" FOREIGN KEY ("attachmentObjectId") REFERENCES "stored_objects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

