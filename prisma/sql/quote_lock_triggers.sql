-- =============================================================================
--  Bloqueo de revisiones a nivel de base de datos (defensa en profundidad).
--  La capa de servicio ya valida con engine/revision.ts → assertQuoteEditable(),
--  pero estos triggers garantizan que NINGÚN cliente (scripts, Prisma Studio,
--  SQL manual) pueda alterar una revisión aprobada o enviada al cliente.
--
--  Aplicar después de la primera migración:
--    npx prisma migrate dev --create-only --name quote_lock_triggers
--    (pegar este archivo en el migration.sql generado) → npx prisma migrate dev
-- =============================================================================

CREATE OR REPLACE FUNCTION erp_assert_quote_unlocked(p_quote_id text)
RETURNS void AS $$
DECLARE
  v_locked boolean;
  v_code   text;
  v_rev    text;
BEGIN
  SELECT "isLocked", code, revision INTO v_locked, v_code, v_rev
  FROM project_quotes WHERE id = p_quote_id;

  IF v_locked THEN
    RAISE EXCEPTION 'La cotización % Rev % está bloqueada. Cree una nueva revisión.', v_code, v_rev
      USING ERRCODE = 'P0001';
  END IF;
END;
$$ LANGUAGE plpgsql;

-- --- Tablas que cuelgan directamente de la cotización ------------------------
CREATE OR REPLACE FUNCTION erp_guard_quote_child()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM erp_assert_quote_unlocked(OLD."quoteId");
    RETURN OLD;
  END IF;
  PERFORM erp_assert_quote_unlocked(NEW."quoteId");
  IF TG_OP = 'UPDATE' AND NEW."quoteId" <> OLD."quoteId" THEN
    PERFORM erp_assert_quote_unlocked(OLD."quoteId");
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_wbs_items_lock       BEFORE INSERT OR UPDATE OR DELETE ON wbs_items
  FOR EACH ROW EXECUTE FUNCTION erp_guard_quote_child();
CREATE TRIGGER trg_overhead_items_lock  BEFORE INSERT OR UPDATE OR DELETE ON overhead_items
  FOR EACH ROW EXECUTE FUNCTION erp_guard_quote_child();
CREATE TRIGGER trg_quote_markups_lock   BEFORE INSERT OR UPDATE OR DELETE ON quote_markups
  FOR EACH ROW EXECUTE FUNCTION erp_guard_quote_child();

-- --- APU (cabecera → partida → cotización) ------------------------------------
CREATE OR REPLACE FUNCTION erp_guard_apu_header()
RETURNS trigger AS $$
DECLARE v_quote text;
BEGIN
  SELECT w."quoteId" INTO v_quote FROM wbs_items w
  WHERE w.id = COALESCE(NEW."wbsItemId", OLD."wbsItemId");
  PERFORM erp_assert_quote_unlocked(v_quote);
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_apu_headers_lock BEFORE INSERT OR UPDATE OR DELETE ON apu_headers
  FOR EACH ROW EXECUTE FUNCTION erp_guard_apu_header();

CREATE OR REPLACE FUNCTION erp_guard_apu_detail()
RETURNS trigger AS $$
DECLARE v_quote text;
BEGIN
  SELECT w."quoteId" INTO v_quote
  FROM apu_headers h JOIN wbs_items w ON w.id = h."wbsItemId"
  WHERE h.id = COALESCE(NEW."apuHeaderId", OLD."apuHeaderId");
  PERFORM erp_assert_quote_unlocked(v_quote);
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_apu_details_lock BEFORE INSERT OR UPDATE OR DELETE ON apu_details
  FOR EACH ROW EXECUTE FUNCTION erp_guard_apu_detail();

-- --- Cabecera de la cotización ------------------------------------------------
-- En una revisión bloqueada solo pueden cambiar los campos de workflow
-- (status, sentAt, awardedAt, lostReason, updatedAt). No se puede desbloquear
-- ni eliminar. Los textos comerciales del FCC (condiciones, validez, lugar…)
-- forman parte de lo aprobado y también quedan fijos, igual que el calendario
-- congelado al enviar a aprobación (frozenCalendar).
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
    OR NEW."executionDays" IS DISTINCT FROM OLD."executionDays"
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

CREATE TRIGGER trg_project_quotes_lock BEFORE UPDATE OR DELETE ON project_quotes
  FOR EACH ROW EXECUTE FUNCTION erp_guard_project_quote();
