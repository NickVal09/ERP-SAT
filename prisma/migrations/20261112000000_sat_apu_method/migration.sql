-- Libro maestro APU.xlsx (SAT INDUSTRIALES): método de cálculo SAT_APU, % GG exigido,
-- GG por plazo, rendimiento de equipos, costo de mano de obra REMYPE y precios con 10 decimales.

-- GG por plazo de ejecución ofertado
ALTER TYPE "OverheadBasis" ADD VALUE IF NOT EXISTS 'DIAS_PLAZO';

-- Método de cálculo: las revisiones existentes conservan S10 (sin UPDATE: los
-- triggers de bloqueo no se disparan); las nuevas nacen con SAT_APU.
CREATE TYPE "QuoteCalcMethod" AS ENUM ('S10', 'SAT_APU');
ALTER TABLE "project_quotes" ADD COLUMN "calcMethod" "QuoteCalcMethod" NOT NULL DEFAULT 'S10';
ALTER TABLE "project_quotes" ALTER COLUMN "calcMethod" SET DEFAULT 'SAT_APU';

-- % GG exigido por el cliente (null = se oferta el GG real)
ALTER TABLE "quote_markups" ADD COLUMN "ggRequiredPct" DECIMAL(9,6);

-- Rendimiento de equipos (E.Q.) del APU
ALTER TABLE "apu_headers" ADD COLUMN "equipmentDailyOutput" DECIMAL(18,6);

-- Mano de obra: régimen REMYPE y conceptos mensuales de la hoja Personal
ALTER TABLE "labor_rates"
  ADD COLUMN "regime" "LaborRegime" NOT NULL DEFAULT 'REGIMEN_GENERAL',
  ADD COLUMN "eppMonthly" DECIMAL(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN "eppSpecialMonthly" DECIMAL(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN "covidMonthly" DECIMAL(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN "medicalExamMonthly" DECIMAL(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN "cacheDailyCost" DECIMAL(24,10) NOT NULL DEFAULT 0,
  ALTER COLUMN "cacheMonthlyCost" SET DATA TYPE DECIMAL(24,10),
  ALTER COLUMN "cacheHourlyCost" SET DATA TYPE DECIMAL(24,10);
-- Costo diario de las tarifas existentes = costo hora × jornada
UPDATE "labor_rates" SET "cacheDailyCost" = "cacheHourlyCost" * "dailyHours";

-- Precios con 10 decimales (los valores existentes no cambian)
ALTER TABLE "resources"
  ALTER COLUMN "baseCost" SET DATA TYPE DECIMAL(24,10),
  ALTER COLUMN "unitPrice" SET DATA TYPE DECIMAL(24,10);
ALTER TABLE "resource_price_history"
  ALTER COLUMN "baseCost" SET DATA TYPE DECIMAL(24,10),
  ALTER COLUMN "unitPrice" SET DATA TYPE DECIMAL(24,10);
ALTER TABLE "apu_details" ALTER COLUMN "unitPrice" SET DATA TYPE DECIMAL(24,10);
ALTER TABLE "overhead_items" ALTER COLUMN "unitCost" SET DATA TYPE DECIMAL(24,10);
