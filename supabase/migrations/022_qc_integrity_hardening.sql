-- =============================================================================
-- Migration 022: QC & Sewing Cross-Table Integrity Hardening
-- Non-destructive & idempotent. Does NOT delete or modify any existing rows.
--
-- Hardens the 3 gaps identified after Migrations 011–021:
-- 1. Production Update/Delete Floor Guard (hourly_production):
--    - Blocks deleting or reducing/moving sewing output if doing so drops
--      line+style sewing good_qty below already-logged QC checked qty.
--    - Blocks deleting sewing output if doing so drops order-wide net sewing
--      (good_qty - qc reject_qty) below already-logged WIP FINISHING qty.
-- 2. QC Mixed Slot Mode Guard (qc_inspections):
--    - Blocks mixing FULL_DAY and hourly slots for the same
--      (line_id, order_style_id, date), mirroring hourly_production (Mig 014).
-- 3. QC Reject vs. Finishing Cap Guard (qc_inspections):
--    - Blocks increasing QC reject_qty when it pushes order-wide FINISHING
--      above Net Sewing = GREATEST(0, Sewing Good Output - Total QC Rejects).
--    - Deadlock-free: only blocks when the write increases order-wide rejects.
--
-- All trigger functions use SECURITY DEFINER SET search_path = public so
-- line-scoped RLS cannot hide cross-line rows during integrity checks.
-- =============================================================================

-- =============================================================================
-- 1. GUARD hourly_production UPDATE/DELETE AGAINST QC & FINISHING FLOORS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_production_qc_and_finishing_floor()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prev_line_sew INTEGER := 0;
  v_other_line_sew INTEGER := 0;
  v_next_line_sew INTEGER := 0;
  v_qc_checked INTEGER := 0;

  v_prev_order_sew INTEGER := 0;
  v_other_order_sew INTEGER := 0;
  v_next_order_sew INTEGER := 0;
  v_order_qc_reject INTEGER := 0;
  v_finishing INTEGER := 0;
  v_next_net_sew INTEGER := 0;

  v_check_line_qc BOOLEAN := false;
  v_check_order_finishing BOOLEAN := false;
BEGIN
  -- Allow cascading deletes if parent order or line is already being removed
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM public.orders_styles o WHERE o.id = OLD.order_style_id)
       OR NOT EXISTS (SELECT 1 FROM public.sewing_lines l WHERE l.id = OLD.line_id) THEN
      RETURN OLD;
    END IF;
    v_check_line_qc := true;
    v_check_order_finishing := true;
  ELSIF TG_OP = 'UPDATE' THEN
    v_check_line_qc := (
      NEW.good_qty < OLD.good_qty
      OR NEW.line_id IS DISTINCT FROM OLD.line_id
      OR NEW.order_style_id IS DISTINCT FROM OLD.order_style_id
    );
    v_check_order_finishing := (
      NEW.good_qty < OLD.good_qty
      OR NEW.order_style_id IS DISTINCT FROM OLD.order_style_id
    );
  END IF;

  -- Check old (line_id, order_style_id) QC floor whenever sewing qty may drop
  IF v_check_line_qc THEN

    SELECT COALESCE(SUM(q.checked), 0)
    INTO v_qc_checked
    FROM public.qc_inspections q
    WHERE q.line_id = OLD.line_id
      AND q.order_style_id = OLD.order_style_id;

    IF v_qc_checked > 0 THEN
      SELECT COALESCE(SUM(hp.good_qty), 0)
      INTO v_prev_line_sew
      FROM public.hourly_production hp
      WHERE hp.line_id = OLD.line_id
        AND hp.order_style_id = OLD.order_style_id;

      SELECT COALESCE(SUM(hp.good_qty), 0)
      INTO v_other_line_sew
      FROM public.hourly_production hp
      WHERE hp.line_id = OLD.line_id
        AND hp.order_style_id = OLD.order_style_id
        AND hp.id <> OLD.id;

      IF TG_OP = 'UPDATE' THEN
        IF NEW.line_id = OLD.line_id AND NEW.order_style_id = OLD.order_style_id THEN
          v_next_line_sew := v_other_line_sew + NEW.good_qty;
        ELSE
          v_next_line_sew := v_other_line_sew;
        END IF;
      ELSE
        v_next_line_sew := v_other_line_sew;
      END IF;

      -- Deadlock-free: only block when this change lowers line sewing further below QC
      IF v_next_line_sew < v_qc_checked AND v_next_line_sew < v_prev_line_sew THEN
        RAISE EXCEPTION
          'Sewing % blocked: Line sewing output (% pcs) cannot fall below already-logged QC inspected qty (% pcs). Delete or reduce QC inspection entries first.',
          CASE WHEN TG_OP = 'DELETE' THEN 'delete' ELSE 'update' END,
          v_next_line_sew,
          v_qc_checked;
      END IF;
    END IF;
  END IF;

  -- Check old order_style_id Finishing floor (net of QC rejects) on DELETE or UPDATE lowering/moving order
  IF to_regclass('public.wip_stage_logs') IS NOT NULL AND v_check_order_finishing THEN

    SELECT COALESCE(SUM(qty), 0)
    INTO v_finishing
    FROM public.wip_stage_logs
    WHERE order_style_id = OLD.order_style_id
      AND stage = 'FINISHING';

    IF v_finishing > 0 THEN
      SELECT COALESCE(SUM(hp.good_qty), 0)
      INTO v_prev_order_sew
      FROM public.hourly_production hp
      WHERE hp.order_style_id = OLD.order_style_id;

      SELECT COALESCE(SUM(hp.good_qty), 0)
      INTO v_other_order_sew
      FROM public.hourly_production hp
      WHERE hp.order_style_id = OLD.order_style_id
        AND hp.id <> OLD.id;

      IF TG_OP = 'UPDATE' THEN
        IF NEW.order_style_id = OLD.order_style_id THEN
          v_next_order_sew := v_other_order_sew + NEW.good_qty;
        ELSE
          v_next_order_sew := v_other_order_sew;
        END IF;
      ELSE
        v_next_order_sew := v_other_order_sew;
      END IF;

      SELECT COALESCE(SUM(q.reject_qty), 0)
      INTO v_order_qc_reject
      FROM public.qc_inspections q
      WHERE q.order_style_id = OLD.order_style_id;

      v_next_net_sew := GREATEST(0, v_next_order_sew - v_order_qc_reject);

      IF v_next_net_sew < v_finishing AND v_next_order_sew < v_prev_order_sew THEN
        IF v_order_qc_reject > 0 THEN
          RAISE EXCEPTION
            'Sewing % blocked: Net Sewing (% pcs = % Good - % QC Reject) cannot fall below logged Finishing (% pcs). Reduce Finishing first.',
            CASE WHEN TG_OP = 'DELETE' THEN 'delete' ELSE 'update' END,
            v_next_net_sew,
            v_next_order_sew,
            v_order_qc_reject,
            v_finishing;
        ELSE
          RAISE EXCEPTION
            'Sewing % blocked: total sewing output (% pcs) cannot fall below logged Finishing (% pcs). Reduce Finishing first.',
            CASE WHEN TG_OP = 'DELETE' THEN 'delete' ELSE 'update' END,
            v_next_order_sew,
            v_finishing;
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_production_qc_and_finishing_floor ON public.hourly_production;
CREATE TRIGGER trg_production_qc_and_finishing_floor
BEFORE UPDATE OR DELETE
ON public.hourly_production
FOR EACH ROW
EXECUTE FUNCTION public.enforce_production_qc_and_finishing_floor();

-- =============================================================================
-- 2. BLOCK MIXING FULL_DAY AND HOURLY SLOTS IN qc_inspections
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_qc_no_mixed_slot_modes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.hour_slot = 'FULL_DAY' THEN
    IF EXISTS (
      SELECT 1
      FROM public.qc_inspections q
      WHERE q.line_id = NEW.line_id
        AND q.order_style_id = NEW.order_style_id
        AND q.date = NEW.date
        AND q.hour_slot <> 'FULL_DAY'
        AND (TG_OP = 'INSERT' OR q.id <> OLD.id)
    ) THEN
      RAISE EXCEPTION
        'QC entry rejected: hourly inspection entries already exist for this line, style, and date. Delete hourly QC rows before logging FULL_DAY.';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM public.qc_inspections q
      WHERE q.line_id = NEW.line_id
        AND q.order_style_id = NEW.order_style_id
        AND q.date = NEW.date
        AND q.hour_slot = 'FULL_DAY'
        AND (TG_OP = 'INSERT' OR q.id <> OLD.id)
    ) THEN
      RAISE EXCEPTION
        'QC entry rejected: a FULL_DAY summary already exists for this line, style, and date. Delete the FULL_DAY QC entry before logging hourly slots.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_qc_no_mixed_slot_modes ON public.qc_inspections;
CREATE TRIGGER trg_qc_no_mixed_slot_modes
BEFORE INSERT OR UPDATE
ON public.qc_inspections
FOR EACH ROW
EXECUTE FUNCTION public.enforce_qc_no_mixed_slot_modes();

-- =============================================================================
-- 3. BLOCK INCREASING QC REJECTS IF FINISHING WOULD EXCEED NET SEWING
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_qc_finishing_reject_cap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_finishing INTEGER := 0;
  v_sew INTEGER := 0;
  v_prev_reject INTEGER := 0;
  v_other_reject INTEGER := 0;
  v_next_reject INTEGER := 0;
  v_next_net_sew INTEGER := 0;
BEGIN
  IF to_regclass('public.wip_stage_logs') IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(qty), 0)
  INTO v_finishing
  FROM public.wip_stage_logs
  WHERE order_style_id = NEW.order_style_id
    AND stage = 'FINISHING';

  IF v_finishing <= 0 THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(q.reject_qty), 0)
  INTO v_prev_reject
  FROM public.qc_inspections q
  WHERE q.order_style_id = NEW.order_style_id;

  SELECT COALESCE(SUM(q.reject_qty), 0)
  INTO v_other_reject
  FROM public.qc_inspections q
  WHERE q.order_style_id = NEW.order_style_id
    AND (TG_OP = 'INSERT' OR q.id <> OLD.id);

  v_next_reject := v_other_reject + COALESCE(NEW.reject_qty, 0);

  -- Deadlock-free: only enforce when this write increases total rejects on the target order
  IF v_next_reject <= v_prev_reject THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(hp.good_qty), 0)
  INTO v_sew
  FROM public.hourly_production hp
  WHERE hp.order_style_id = NEW.order_style_id;

  v_next_net_sew := GREATEST(0, v_sew - v_next_reject);

  IF v_finishing > v_next_net_sew THEN
    RAISE EXCEPTION
      'QC entry rejected: increasing QC Rejects to % pcs drops Net Sewing to % pcs (% Good - % Reject), which is below already-logged Finishing (% pcs). Reduce Finishing first.',
      v_next_reject,
      v_next_net_sew,
      v_sew,
      v_next_reject,
      v_finishing;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_qc_enforce_finishing_reject_cap ON public.qc_inspections;
CREATE TRIGGER trg_qc_enforce_finishing_reject_cap
BEFORE INSERT OR UPDATE
ON public.qc_inspections
FOR EACH ROW
EXECUTE FUNCTION public.enforce_qc_finishing_reject_cap();

-- Restrict direct RPC execution of internal trigger functions
REVOKE ALL ON FUNCTION public.enforce_production_qc_and_finishing_floor() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_qc_no_mixed_slot_modes() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_qc_finishing_reject_cap() FROM PUBLIC, anon;
