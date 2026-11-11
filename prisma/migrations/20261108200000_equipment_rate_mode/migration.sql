-- Modo de tarifa de equipos: CALCULADA (IMA / alquiler + operación) o DIRECTA (costo horario ingresado).
-- Los equipos existentes quedan en DIRECTA: conservan su costo actual hasta que se registren sus parámetros.
CREATE TYPE "EquipmentRateMode" AS ENUM ('CALCULADA', 'DIRECTA');

ALTER TABLE "equipment" ADD COLUMN "rateMode" "EquipmentRateMode" NOT NULL DEFAULT 'DIRECTA';
