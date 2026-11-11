-- Ficha de almacén de equipos: número de serie, horómetro, estado operativo y
-- fotografías (principal y placa de características) en storage/equipos/<código>/.

CREATE TYPE "EquipmentStatus" AS ENUM ('OPERATIVO', 'EN_MANTENIMIENTO', 'EN_OBRA', 'BAJA');

ALTER TABLE "equipment"
  ADD COLUMN "serialNumber" TEXT,
  ADD COLUMN "hourMeter" DECIMAL(12,1),
  ADD COLUMN "status" "EquipmentStatus" NOT NULL DEFAULT 'OPERATIVO',
  ADD COLUMN "imageUrl" TEXT,
  ADD COLUMN "imageKey" TEXT,
  ADD COLUMN "plateImageUrl" TEXT,
  ADD COLUMN "plateImageKey" TEXT;
