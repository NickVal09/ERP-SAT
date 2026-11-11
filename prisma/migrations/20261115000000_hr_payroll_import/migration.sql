-- Carga masiva de personal desde la planilla mensual (RR. HH.)

-- CreateEnum
CREATE TYPE "PensionSystem" AS ENUM ('ONP', 'AFP_HABITAT', 'AFP_INTEGRA', 'AFP_PRIMA', 'AFP_PROFUTURO');

-- CreateEnum
CREATE TYPE "AfpCommission" AS ENUM ('FLUJO', 'MIXTA');

-- AlterTable
ALTER TABLE "job_titles" ADD COLUMN     "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "afpCommission" "AfpCommission",
ADD COLUMN     "bankAccount" VARCHAR(30),
ADD COLUMN     "bankName" VARCHAR(80),
ADD COLUMN     "baseSalary" DECIMAL(12,2),
ADD COLUMN     "cuspp" VARCHAR(20),
ADD COLUMN     "familyAllowance" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "familyAllowanceAmount" DECIMAL(10,2),
ADD COLUMN     "pensionSystem" "PensionSystem",
ADD COLUMN     "terminationDate" DATE;

-- CreateTable
CREATE TABLE "employee_imports" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "sheet" TEXT NOT NULL,
    "summary" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_imports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "employee_imports_number_key" ON "employee_imports"("number");

-- CreateIndex
CREATE INDEX "employee_imports_sha256_idx" ON "employee_imports"("sha256");

-- AddForeignKey
ALTER TABLE "employee_imports" ADD CONSTRAINT "employee_imports_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Montos de planilla no negativos (la coherencia cese ↔ estado la controla la aplicación:
-- una fecha de cese futura es un cese programado y el colaborador sigue activo).
ALTER TABLE "employees" ADD CONSTRAINT "employees_base_salary_nonneg" CHECK ("baseSalary" IS NULL OR "baseSalary" >= 0);
ALTER TABLE "employees" ADD CONSTRAINT "employees_family_allowance_nonneg" CHECK ("familyAllowanceAmount" IS NULL OR "familyAllowanceAmount" >= 0);
