-- Calendario congelado en la cotización desde que se envía a aprobación.
-- Las firmas cubren los días hábiles del plazo; si luego se edita un feriado o la
-- máscara del calendario maestro, la revisión firmada conserva el suyo.

ALTER TABLE "project_quotes" ADD COLUMN "frozenCalendar" JSONB;

-- 1) Congelar el calendario vigente en las revisiones ya enviadas a aprobación,
--    rechazadas o bloqueadas (antes de ampliar el trigger, que aún no vigila la columna).
--    Solo los feriados dentro del plazo: son los únicos que cuentan en los días hábiles.
UPDATE "project_quotes" q
SET "frozenCalendar" = jsonb_build_object(
  'name', (SELECT c."name" FROM "work_calendars" c WHERE c."id" = q."calendarId"),
  'weekendMask', COALESCE((SELECT c."weekendMask" FROM "work_calendars" c WHERE c."id" = q."calendarId"), '0000001'),
  'holidays', CASE
    WHEN q."startDate" IS NULL OR q."endDate" IS NULL OR q."calendarId" IS NULL THEN '[]'::jsonb
    ELSE COALESCE((
      SELECT jsonb_agg(jsonb_build_object('date', to_char(h."date", 'YYYY-MM-DD'), 'name', h."name") ORDER BY h."date")
      FROM "holidays" h
      WHERE h."calendarId" = q."calendarId"
        AND h."date" BETWEEN LEAST(q."startDate", q."endDate") AND GREATEST(q."startDate", q."endDate")
    ), '[]'::jsonb)
  END
)
WHERE q."isLocked" OR q."status" IN ('EN_REVISION', 'RECHAZADA');

-- 2) El calendario congelado forma parte de lo aprobado (ver prisma/sql/quote_lock_triggers.sql)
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
    OR NEW."frozenCalendar" IS DISTINCT FROM OLD."frozenCalendar"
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
