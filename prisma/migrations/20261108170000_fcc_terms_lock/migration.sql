-- FCC: garantía en las condiciones comerciales
-- y bloqueo de los textos comerciales en revisiones aprobadas (ver prisma/sql/quote_lock_triggers.sql)

ALTER TABLE "project_quotes" ADD COLUMN "warrantyTerms" TEXT;

CREATE OR REPLACE FUNCTION erp_guard_project_quote()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."isLocked" THEN
      RAISE EXCEPTION 'No se puede eliminar la cotización bloqueada % Rev %', OLD.code, OLD.revision;
    END IF;
    RETURN OLD;
  END IF;

  IF OLD."isLocked" AND (
       NEW."isLocked" IS DISTINCT FROM OLD."isLocked"
    OR NEW."clientId" IS DISTINCT FROM OLD."clientId"
    OR NEW.currency IS DISTINCT FROM OLD.currency
    OR NEW."dailyHours" IS DISTINCT FROM OLD."dailyHours"
    OR NEW."startDate" IS DISTINCT FROM OLD."startDate"
    OR NEW."endDate" IS DISTINCT FROM OLD."endDate"
    OR NEW."calendarId" IS DISTINCT FROM OLD."calendarId"
    OR NEW."supervisionAllocation" IS DISTINCT FROM OLD."supervisionAllocation"
    OR NEW."lockedSnapshot" IS DISTINCT FROM OLD."lockedSnapshot"
    OR NEW."cacheTotal" IS DISTINCT FROM OLD."cacheTotal"
    OR NEW."cacheDirectCost" IS DISTINCT FROM OLD."cacheDirectCost"
    OR NEW.scope IS DISTINCT FROM OLD.scope
    OR NEW.title IS DISTINCT FROM OLD.title
    OR NEW.location IS DISTINCT FROM OLD.location
    OR NEW.discipline IS DISTINCT FROM OLD.discipline
    OR NEW."quoteDate" IS DISTINCT FROM OLD."quoteDate"
    OR NEW."validityDays" IS DISTINCT FROM OLD."validityDays"
    OR NEW."exchangeRate" IS DISTINCT FROM OLD."exchangeRate"
    OR NEW."contactId" IS DISTINCT FROM OLD."contactId"
    OR NEW.exclusions IS DISTINCT FROM OLD.exclusions
    OR NEW."paymentTerms" IS DISTINCT FROM OLD."paymentTerms"
    OR NEW."deliveryTerms" IS DISTINCT FROM OLD."deliveryTerms"
    OR NEW."warrantyTerms" IS DISTINCT FROM OLD."warrantyTerms"
    OR NEW.notes IS DISTINCT FROM OLD.notes
  ) THEN
    RAISE EXCEPTION 'La cotización % Rev % está bloqueada. Cree una nueva revisión.', OLD.code, OLD.revision;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
