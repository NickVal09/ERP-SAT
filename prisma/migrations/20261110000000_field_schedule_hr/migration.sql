-- CreateEnum
CREATE TYPE "DependencyType" AS ENUM ('FS', 'SS');

-- CreateEnum
CREATE TYPE "LaborRegime" AS ENUM ('CONSTRUCCION_CIVIL', 'REGIMEN_GENERAL', 'MYPE', 'LOCACION_SERVICIOS');

-- CreateEnum
CREATE TYPE "EmoResult" AS ENUM ('APTO', 'APTO_CON_RESTRICCIONES', 'NO_APTO');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENTE', 'FALTA', 'DESCANSO_MEDICO', 'VACACIONES', 'PERMISO');

-- CreateEnum
CREATE TYPE "LibraryDocType" AS ENUM ('PETS', 'INSTRUCTIVO', 'PROTOCOLO', 'OTRO');

-- AlterTable
ALTER TABLE "daily_log_labor" ADD COLUMN     "employeeId" TEXT;

-- AlterTable
ALTER TABLE "daily_log_materials" ADD COLUMN     "warehouseId" TEXT;

-- AlterTable
ALTER TABLE "daily_work_logs" ADD COLUMN     "interferences" TEXT,
ADD COLUMN     "number" TEXT,
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedById" TEXT,
ADD COLUMN     "shiftEnd" VARCHAR(5),
ADD COLUMN     "shiftStart" VARCHAR(5),
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "talkAttendees" INTEGER,
ADD COLUMN     "talkTopic" TEXT;

-- AlterTable
ALTER TABLE "work_order_tasks" ADD COLUMN     "crews" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "dailyOutput" DECIMAL(18,6),
ADD COLUMN     "durationDays" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "work_orders" ADD COLUMN     "calendarId" TEXT,
ADD COLUMN     "supervisorId" TEXT;

-- CreateTable
CREATE TABLE "task_dependencies" (
    "id" TEXT NOT NULL,
    "predecessorId" TEXT NOT NULL,
    "successorId" TEXT NOT NULL,
    "type" "DependencyType" NOT NULL DEFAULT 'FS',
    "lagDays" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "task_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_baselines" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "calendarName" TEXT,
    "weekendMask" CHAR(7) NOT NULL,
    "holidays" JSONB NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "workingDays" INTEGER NOT NULL,
    "budgetCost" DECIMAL(18,4) NOT NULL,
    "notes" TEXT,
    "fixedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fixedById" TEXT NOT NULL,

    CONSTRAINT "schedule_baselines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_baseline_tasks" (
    "id" TEXT NOT NULL,
    "baselineId" TEXT NOT NULL,
    "wbsItemId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "unit" TEXT,
    "plannedQty" DECIMAL(18,6) NOT NULL,
    "dailyOutput" DECIMAL(18,6),
    "crews" INTEGER NOT NULL DEFAULT 1,
    "durationDays" INTEGER NOT NULL,
    "plannedStart" DATE NOT NULL,
    "plannedEnd" DATE NOT NULL,
    "plannedCost" DECIMAL(18,4) NOT NULL,
    "predecessors" TEXT[],

    CONSTRAINT "schedule_baseline_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_log_photos" (
    "id" TEXT NOT NULL,
    "dailyLogId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "caption" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "daily_log_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_titles" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "specialty" TEXT,
    "laborResourceId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "job_titles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" TEXT NOT NULL,
    "dni" VARCHAR(12) NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "jobTitleId" TEXT NOT NULL,
    "laborRegime" "LaborRegime" NOT NULL DEFAULT 'CONSTRUCCION_CIVIL',
    "hourlyRate" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "dailyRate" DECIMAL(12,4) NOT NULL DEFAULT 0,
    "phone" TEXT,
    "email" TEXT,
    "hireDate" DATE,
    "sctrInsurer" TEXT,
    "sctrPolicy" TEXT,
    "sctrExpiry" DATE,
    "emoDate" DATE,
    "emoExpiry" DATE,
    "emoResult" "EmoResult",
    "userId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_trainings" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "provider" TEXT,
    "hours" DECIMAL(6,2),
    "completedAt" DATE NOT NULL,
    "expiresAt" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_trainings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crew_assignments" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "plannedHours" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "releasedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crew_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "workOrderId" TEXT,
    "dailyLogId" TEXT,
    "status" "AttendanceStatus" NOT NULL DEFAULT 'PRESENTE',
    "normalHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "overtime25Hours" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "overtime35Hours" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "holidayHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'PARTE',
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "library_documents" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "specialty" TEXT NOT NULL,
    "docType" "LibraryDocType" NOT NULL,
    "version" TEXT NOT NULL DEFAULT '1',
    "description" TEXT,
    "fileKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "library_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "task_dependencies_successorId_idx" ON "task_dependencies"("successorId");

-- CreateIndex
CREATE UNIQUE INDEX "task_dependencies_predecessorId_successorId_key" ON "task_dependencies"("predecessorId", "successorId");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_baselines_workOrderId_version_key" ON "schedule_baselines"("workOrderId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "schedule_baseline_tasks_baselineId_wbsItemId_key" ON "schedule_baseline_tasks"("baselineId", "wbsItemId");

-- CreateIndex
CREATE INDEX "daily_log_photos_dailyLogId_sortOrder_idx" ON "daily_log_photos"("dailyLogId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "job_titles_code_key" ON "job_titles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "job_titles_name_key" ON "job_titles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "employees_dni_key" ON "employees"("dni");

-- CreateIndex
CREATE UNIQUE INDEX "employees_userId_key" ON "employees"("userId");

-- CreateIndex
CREATE INDEX "employees_lastName_firstName_idx" ON "employees"("lastName", "firstName");

-- CreateIndex
CREATE INDEX "employee_trainings_employeeId_idx" ON "employee_trainings"("employeeId");

-- CreateIndex
CREATE INDEX "crew_assignments_workOrderId_idx" ON "crew_assignments"("workOrderId");

-- CreateIndex
CREATE INDEX "crew_assignments_employeeId_idx" ON "crew_assignments"("employeeId");

-- CreateIndex
CREATE INDEX "attendance_records_date_idx" ON "attendance_records"("date");

-- CreateIndex
CREATE INDEX "attendance_records_employeeId_date_idx" ON "attendance_records"("employeeId", "date");

-- CreateIndex
CREATE INDEX "attendance_records_dailyLogId_idx" ON "attendance_records"("dailyLogId");

-- CreateIndex
CREATE UNIQUE INDEX "library_documents_code_key" ON "library_documents"("code");

-- CreateIndex
CREATE INDEX "library_documents_specialty_docType_idx" ON "library_documents"("specialty", "docType");

-- CreateIndex
CREATE INDEX "daily_log_labor_employeeId_idx" ON "daily_log_labor"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "daily_work_logs_number_key" ON "daily_work_logs"("number");

-- CreateIndex
CREATE INDEX "work_orders_supervisorId_idx" ON "work_orders"("supervisorId");

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_supervisorId_fkey" FOREIGN KEY ("supervisorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "work_calendars"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_predecessorId_fkey" FOREIGN KEY ("predecessorId") REFERENCES "work_order_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_successorId_fkey" FOREIGN KEY ("successorId") REFERENCES "work_order_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_baselines" ADD CONSTRAINT "schedule_baselines_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_baselines" ADD CONSTRAINT "schedule_baselines_fixedById_fkey" FOREIGN KEY ("fixedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_baseline_tasks" ADD CONSTRAINT "schedule_baseline_tasks_baselineId_fkey" FOREIGN KEY ("baselineId") REFERENCES "schedule_baselines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_baseline_tasks" ADD CONSTRAINT "schedule_baseline_tasks_wbsItemId_fkey" FOREIGN KEY ("wbsItemId") REFERENCES "wbs_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_work_logs" ADD CONSTRAINT "daily_work_logs_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_photos" ADD CONSTRAINT "daily_log_photos_dailyLogId_fkey" FOREIGN KEY ("dailyLogId") REFERENCES "daily_work_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_photos" ADD CONSTRAINT "daily_log_photos_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_labor" ADD CONSTRAINT "daily_log_labor_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_materials" ADD CONSTRAINT "daily_log_materials_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_titles" ADD CONSTRAINT "job_titles_laborResourceId_fkey" FOREIGN KEY ("laborResourceId") REFERENCES "resources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_jobTitleId_fkey" FOREIGN KEY ("jobTitleId") REFERENCES "job_titles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_trainings" ADD CONSTRAINT "employee_trainings_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_assignments" ADD CONSTRAINT "crew_assignments_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_assignments" ADD CONSTRAINT "crew_assignments_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crew_assignments" ADD CONSTRAINT "crew_assignments_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_dailyLogId_fkey" FOREIGN KEY ("dailyLogId") REFERENCES "daily_work_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "library_documents" ADD CONSTRAINT "library_documents_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
--  Línea base contractual del cronograma: solo inserción (no se modifica).
--  Una reprogramación cambia work_order_tasks; la línea base queda como se fijó.
-- =============================================================================
CREATE OR REPLACE FUNCTION erp_guard_schedule_baseline() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La línea base del cronograma es inmutable (%).', TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_schedule_baselines_immutable
  BEFORE UPDATE ON "schedule_baselines"
  FOR EACH ROW EXECUTE FUNCTION erp_guard_schedule_baseline();

CREATE TRIGGER trg_schedule_baseline_tasks_immutable
  BEFORE UPDATE ON "schedule_baseline_tasks"
  FOR EACH ROW EXECUTE FUNCTION erp_guard_schedule_baseline();

-- Reglas de negocio básicas
ALTER TABLE "work_order_tasks" ADD CONSTRAINT "work_order_tasks_crews_check" CHECK ("crews" >= 1);
ALTER TABLE "work_order_tasks" ADD CONSTRAINT "work_order_tasks_duration_check" CHECK ("durationDays" >= 1);
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_self_check" CHECK ("predecessorId" <> "successorId");
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_hours_check"
  CHECK ("normalHours" >= 0 AND "overtime25Hours" >= 0 AND "overtime35Hours" >= 0 AND "holidayHours" >= 0);
