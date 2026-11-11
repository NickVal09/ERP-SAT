-- CreateEnum
CREATE TYPE "PetarType" AS ENUM ('ALTURA', 'CALIENTE', 'ESPACIO_CONFINADO', 'ELECTRICO_LOTO');

-- CreateEnum
CREATE TYPE "PermitStatus" AS ENUM ('BORRADOR', 'AUTORIZADO', 'CERRADO', 'ANULADO');

-- CreateEnum
CREATE TYPE "InspectionResult" AS ENUM ('APTO', 'NO_APTO');

-- CreateEnum
CREATE TYPE "SignatureRole" AS ENUM ('SUPERVISOR_SSOMA', 'RESIDENTE', 'SUPERVISOR', 'TRABAJADOR', 'EXPOSITOR', 'ALMACEN');

-- CreateEnum
CREATE TYPE "TrainingKind" AS ENUM ('CAPACITACION', 'INDUCCION');

-- AlterEnum
ALTER TYPE "MovementType" ADD VALUE 'SALDO_INICIAL';

-- AlterTable
ALTER TABLE "employee_trainings" ADD COLUMN     "kind" "TrainingKind" NOT NULL DEFAULT 'CAPACITACION';

-- AlterTable
ALTER TABLE "equipment" ADD COLUMN     "currentWorkOrderId" TEXT,
ADD COLUMN     "location" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "units" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "inventory_balances" ADD COLUMN     "location" TEXT;

-- CreateTable
CREATE TABLE "wbs_item_procedures" (
    "wbsItemId" TEXT NOT NULL,
    "procedureCode" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wbs_item_procedures_pkey" PRIMARY KEY ("wbsItemId","procedureCode")
);

-- CreateTable
CREATE TABLE "apu_template_procedures" (
    "apuTemplateId" TEXT NOT NULL,
    "procedureCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "apu_template_procedures_pkey" PRIMARY KEY ("apuTemplateId","procedureCode")
);

-- CreateTable
CREATE TABLE "safety_files" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "procedures" JSONB NOT NULL,
    "petarTypes" "PetarType"[],
    "compiledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "compiledById" TEXT NOT NULL,
    "notes" TEXT,

    CONSTRAINT "safety_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "iperc_rows" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "wbsItemId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "activity" TEXT NOT NULL,
    "task" TEXT,
    "hazard" TEXT NOT NULL,
    "risk" TEXT NOT NULL,
    "peopleIdx" INTEGER NOT NULL DEFAULT 2,
    "procedureIdx" INTEGER NOT NULL DEFAULT 1,
    "trainingIdx" INTEGER NOT NULL DEFAULT 2,
    "exposureIdx" INTEGER NOT NULL DEFAULT 2,
    "severity" INTEGER NOT NULL DEFAULT 2,
    "controls" TEXT NOT NULL,
    "residualProb" INTEGER,
    "residualSeverity" INTEGER,
    "responsible" TEXT,
    "procedureCode" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "iperc_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_permits" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "type" "PetarType" NOT NULL,
    "workDate" DATE NOT NULL,
    "startTime" VARCHAR(5),
    "endTime" VARCHAR(5),
    "location" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "wbsItemIds" TEXT[],
    "workerIds" TEXT[],
    "workers" JSONB NOT NULL,
    "checklist" JSONB NOT NULL,
    "ppe" TEXT[],
    "status" "PermitStatus" NOT NULL DEFAULT 'BORRADOR',
    "authorizedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "closeNote" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_permits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_analyses" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "workDate" DATE NOT NULL,
    "shift" "Shift" NOT NULL DEFAULT 'DIA',
    "wbsItemId" TEXT,
    "activity" TEXT NOT NULL,
    "location" TEXT,
    "steps" JSONB NOT NULL,
    "ppe" TEXT[],
    "workerIds" TEXT[],
    "workers" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "safety_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_talks" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "talkDate" DATE NOT NULL,
    "shift" "Shift" NOT NULL DEFAULT 'DIA',
    "topic" TEXT NOT NULL,
    "speaker" TEXT NOT NULL,
    "durationMin" INTEGER NOT NULL DEFAULT 5,
    "attendeeIds" TEXT[],
    "attendees" JSONB NOT NULL,
    "attendeeCount" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "safety_talks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tool_inspections" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "inspectedOn" DATE NOT NULL,
    "period" VARCHAR(7) NOT NULL,
    "color" TEXT NOT NULL,
    "result" "InspectionResult" NOT NULL,
    "checklist" JSONB NOT NULL,
    "notes" TEXT,
    "inspectorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tool_inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ppe_deliveries" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "deliveredOn" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "notes" TEXT,
    "deliveredById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ppe_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "procedure_acks" (
    "id" TEXT NOT NULL,
    "procedureCode" TEXT NOT NULL,
    "procedureVersion" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "workOrderId" TEXT,
    "ackDate" DATE NOT NULL,
    "instructorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "procedure_acks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_signatures" (
    "id" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "role" "SignatureRole" NOT NULL,
    "signerName" TEXT NOT NULL,
    "userId" TEXT,
    "employeeId" TEXT,
    "image" BYTEA NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "safety_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_imports" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "summary" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_imports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "safety_files_workOrderId_key" ON "safety_files"("workOrderId");

-- CreateIndex
CREATE INDEX "iperc_rows_workOrderId_sortOrder_idx" ON "iperc_rows"("workOrderId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "work_permits_number_key" ON "work_permits"("number");

-- CreateIndex
CREATE INDEX "work_permits_workOrderId_workDate_idx" ON "work_permits"("workOrderId", "workDate");

-- CreateIndex
CREATE UNIQUE INDEX "safety_analyses_number_key" ON "safety_analyses"("number");

-- CreateIndex
CREATE INDEX "safety_analyses_workOrderId_workDate_idx" ON "safety_analyses"("workOrderId", "workDate");

-- CreateIndex
CREATE UNIQUE INDEX "safety_talks_workOrderId_talkDate_shift_key" ON "safety_talks"("workOrderId", "talkDate", "shift");

-- CreateIndex
CREATE INDEX "tool_inspections_resourceId_period_idx" ON "tool_inspections"("resourceId", "period");

-- CreateIndex
CREATE INDEX "ppe_deliveries_employeeId_deliveredOn_idx" ON "ppe_deliveries"("employeeId", "deliveredOn");

-- CreateIndex
CREATE INDEX "procedure_acks_employeeId_idx" ON "procedure_acks"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "procedure_acks_procedureCode_procedureVersion_employeeId_key" ON "procedure_acks"("procedureCode", "procedureVersion", "employeeId");

-- CreateIndex
CREATE INDEX "safety_signatures_entity_entityId_idx" ON "safety_signatures"("entity", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "safety_signatures_entity_entityId_role_signerName_key" ON "safety_signatures"("entity", "entityId", "role", "signerName");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_imports_number_key" ON "inventory_imports"("number");

-- CreateIndex
CREATE INDEX "equipment_currentWorkOrderId_idx" ON "equipment"("currentWorkOrderId");

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_currentWorkOrderId_fkey" FOREIGN KEY ("currentWorkOrderId") REFERENCES "work_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wbs_item_procedures" ADD CONSTRAINT "wbs_item_procedures_wbsItemId_fkey" FOREIGN KEY ("wbsItemId") REFERENCES "wbs_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apu_template_procedures" ADD CONSTRAINT "apu_template_procedures_apuTemplateId_fkey" FOREIGN KEY ("apuTemplateId") REFERENCES "apu_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_files" ADD CONSTRAINT "safety_files_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_files" ADD CONSTRAINT "safety_files_compiledById_fkey" FOREIGN KEY ("compiledById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "iperc_rows" ADD CONSTRAINT "iperc_rows_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "iperc_rows" ADD CONSTRAINT "iperc_rows_wbsItemId_fkey" FOREIGN KEY ("wbsItemId") REFERENCES "wbs_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_permits" ADD CONSTRAINT "work_permits_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_permits" ADD CONSTRAINT "work_permits_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_analyses" ADD CONSTRAINT "safety_analyses_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_analyses" ADD CONSTRAINT "safety_analyses_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_talks" ADD CONSTRAINT "safety_talks_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "safety_talks" ADD CONSTRAINT "safety_talks_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tool_inspections" ADD CONSTRAINT "tool_inspections_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tool_inspections" ADD CONSTRAINT "tool_inspections_inspectorId_fkey" FOREIGN KEY ("inspectorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppe_deliveries" ADD CONSTRAINT "ppe_deliveries_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ppe_deliveries" ADD CONSTRAINT "ppe_deliveries_deliveredById_fkey" FOREIGN KEY ("deliveredById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_acks" ADD CONSTRAINT "procedure_acks_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_acks" ADD CONSTRAINT "procedure_acks_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "procedure_acks" ADD CONSTRAINT "procedure_acks_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_imports" ADD CONSTRAINT "inventory_imports_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

