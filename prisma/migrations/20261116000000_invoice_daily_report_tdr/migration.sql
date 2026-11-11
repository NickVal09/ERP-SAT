-- CreateEnum
CREATE TYPE "MaintenanceType" AS ENUM ('PREVENTIVO', 'CORRECTIVO');

-- CreateEnum
CREATE TYPE "Workshop" AS ENUM ('ELECTRICO', 'INSTRUMENTACION');

-- CreateEnum
CREATE TYPE "TdrParseStatus" AS ENUM ('PROCESADO', 'SIN_TEXTO', 'ERROR');

-- AlterEnum
ALTER TYPE "QuoteStatus" ADD VALUE 'FACTURADA';

-- AlterEnum
ALTER TYPE "WorkOrderStatus" ADD VALUE 'FACTURADA';

-- AlterTable
ALTER TABLE "daily_work_logs" ADD COLUMN     "activities" JSONB,
ADD COLUMN     "equipmentRunning" BOOLEAN,
ADD COLUMN     "equipmentTag" TEXT,
ADD COLUMN     "findings" TEXT,
ADD COLUMN     "lotoExecuted" BOOLEAN,
ADD COLUMN     "maintenanceType" "MaintenanceType",
ADD COLUMN     "measurements" JSONB,
ADD COLUMN     "sparesAvailable" BOOLEAN,
ADD COLUMN     "toolsComplete" BOOLEAN,
ADD COLUMN     "workshop" "Workshop";

-- CreateTable
CREATE TABLE "quote_tdr_documents" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "parseStatus" "TdrParseStatus" NOT NULL,
    "parseMessage" TEXT,
    "extractedText" TEXT,
    "analysis" JSONB,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_tdr_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "field_visits" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "visitDate" DATE NOT NULL,
    "attendees" JSONB NOT NULL,
    "clientContact" TEXT,
    "clientContactRole" TEXT,
    "accessibility" TEXT,
    "interferences" TEXT,
    "needsScaffold" BOOLEAN NOT NULL DEFAULT false,
    "needsManlift" BOOLEAN NOT NULL DEFAULT false,
    "needsLoto" BOOLEAN NOT NULL DEFAULT false,
    "needsPetar" BOOLEAN NOT NULL DEFAULT false,
    "otherRequirements" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "field_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "field_visit_photos" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "caption" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "field_visit_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "quote_tdr_documents_quoteId_idx" ON "quote_tdr_documents"("quoteId");

-- CreateIndex
CREATE INDEX "field_visits_quoteId_idx" ON "field_visits"("quoteId");

-- CreateIndex
CREATE INDEX "field_visit_photos_visitId_sortOrder_idx" ON "field_visit_photos"("visitId", "sortOrder");

-- AddForeignKey
ALTER TABLE "quote_tdr_documents" ADD CONSTRAINT "quote_tdr_documents_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "project_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_tdr_documents" ADD CONSTRAINT "quote_tdr_documents_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "project_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visit_photos" ADD CONSTRAINT "field_visit_photos_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "field_visits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visit_photos" ADD CONSTRAINT "field_visit_photos_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

