-- Informe Diario de Obra: resumen ejecutivo, verificación ATS / PETAR e incidentes
CREATE TYPE "SafetyCheck" AS ENUM ('CUMPLE', 'NO_CUMPLE', 'NO_APLICA');

ALTER TABLE "daily_work_logs"
  ADD COLUMN "summary" TEXT,
  ADD COLUMN "atsCheck" "SafetyCheck",
  ADD COLUMN "petarCheck" "SafetyCheck",
  ADD COLUMN "incidents" TEXT;
