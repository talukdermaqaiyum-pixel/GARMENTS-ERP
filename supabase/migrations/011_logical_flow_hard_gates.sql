-- =============================================================================
-- Migration 011: End-to-End Logical Flow Hard Gates (PostgreSQL Enforcement)
-- Non-destructive & idempotent. Does NOT delete any existing rows.
--
-- Hard gates enforced at database level (applies to Web, Android, RPC & SQL):
-- 1. QC Inspections:
--    - Style MUST be allocated to that sewing line in line_loading_plans.
--    - Cumulative QC inspected qty on (line_id, order_style_id) cannot exceed
--      cumulative sewing good_qty on that line+style (and sewing output > 0).
-- 2. WIP Pipeline Stage Sequence:
--    - Strictly enforces Cutting >= Input, Sewing >= Finishing >= Packing >= Shipment
--      per order on insert, update, and manual delete of upstream stages.
-- 3. Order 'Completed' Lifecycle Rule:
--    - Order can only be 'Completed' when cumulative SHIPMENT qty >= order.qty
--      (not solely from sewing output).
--    - Automatically syncs order status to/from 'Completed' on SHIPMENT changes.
-- 4. Floor Operations & Pre-Production Gates:
--    - Blocks mixing FULL_DAY and Hourly slots for the same line+style+date
--      (eliminates same-day double-counting).
--    - Blocks creating/updating line_loading_plans if the order has any active
--      'RISK' readiness gate in risk_analysis_items or 'DELAYED' milestone in
--      ta_milestones.
-- =============================================================================

-- =============================================================================
-- GATE 1: QC LINE ALLOCATION & SEWING OUTPUT CAP
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_qc_line_and_output_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_sew_qty INTEGER;
  v_other_qc_checked INTEGER;
BEGIN
  IF NEW.checked <= 0 THEN
    RAISE EXCEPTION 'QC entry rejected: Total Inspected quantity must be greater than 0.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.line_loading_plans p
    WHERE p.line_id = NEW.line_id
      AND p.order_style_id = NEW.order_style_id
  ) THEN
    RAISE EXCEPTION 'QC entry rejected: style is not allocated to this sewing line in Line Loading Plans.';
  END IF;

  SELECT COALESCE(SUM(hp.good_qty), 0)
  INTO v_sew_qty
  FROM public.hourly_production hp
  WHERE hp.line_id = NEW.line_id
    AND hp.order_style_id = NEW.order_style_id;

  IF v_sew_qty <= 0 THEN
    RAISE EXCEPTION 'QC entry rejected: no sewing production output has been logged for this style on this line yet.';
  END IF;

  SELECT COALESCE(SUM(q.checked), 0)
  INTO v_other_qc_checked
  FROM public.qc_inspections q
  WHERE q.line_id = NEW.line_id
    AND q.order_style_id = NEW.order_style_id
    AND (TG_OP = 'INSERT' OR q.id <> OLD.id);

  IF v_other_qc_checked + NEW.checked > v_sew_qty THEN
    RAISE EXCEPTION 'QC entry rejected: cumulative inspected qty (% pcs) exceeds total sewing output (% pcs) on this line.',
      (v_other_qc_checked + NEW.checked), v_sew_qty;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_qc_enforce_line_and_output ON public.qc_inspections;
CREATE TRIGGER trg_qc_enforce_line_and_output
BEFORE INSERT OR UPDATE
ON public.qc_inspections
FOR EACH ROW
EXECUTE FUNCTION public.enforce_qc_line_and_output_gate();

-- =============================================================================
-- GATE 2: WIP PIPELINE STRICT SEQUENTIAL STAGE ENFORCEMENT
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_wip_stage_sequence()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_order_id UUID;
  v_cut INTEGER := 0;
  v_input INTEGER := 0;
  v_sew INTEGER := 0;
  v_finishing INTEGER := 0;
  v_packing INTEGER := 0;
  v_shipment INTEGER := 0;
BEGIN
  v_order_id := COALESCE(NEW.order_style_id, OLD.order_style_id);

  -- Allow cascading deletes when parent order_style is being removed
  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM public.orders_styles o WHERE o.id = v_order_id
  ) THEN
    RETURN OLD;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.qty < 0 THEN
    RAISE EXCEPTION 'WIP stage qty cannot be negative.';
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN stage = 'CUTTING' THEN qty ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN stage = 'INPUT' THEN qty ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN stage = 'FINISHING' THEN qty ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN stage = 'PACKING' THEN qty ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN stage = 'SHIPMENT' THEN qty ELSE 0 END), 0)
  INTO v_cut, v_input, v_finishing, v_packing, v_shipment
  FROM public.wip_stage_logs
  WHERE order_style_id = v_order_id
    AND (TG_OP = 'INSERT' OR id <> OLD.id);

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    CASE NEW.stage
      WHEN 'CUTTING' THEN v_cut := v_cut + NEW.qty;
      WHEN 'INPUT' THEN v_input := v_input + NEW.qty;
      WHEN 'FINISHING' THEN v_finishing := v_finishing + NEW.qty;
      WHEN 'PACKING' THEN v_packing := v_packing + NEW.qty;
      WHEN 'SHIPMENT' THEN v_shipment := v_shipment + NEW.qty;
      ELSE NULL;
    END CASE;
  END IF;

  SELECT COALESCE(SUM(hp.good_qty), 0)
  INTO v_sew
  FROM public.hourly_production hp
  WHERE hp.order_style_id = v_order_id;

  IF v_input > v_cut THEN
    RAISE EXCEPTION 'WIP sequence blocked: Line Input (% pcs) cannot exceed Cutting (% pcs).', v_input, v_cut;
  END IF;

  IF v_finishing > v_sew THEN
    RAISE EXCEPTION 'WIP sequence blocked: Finishing (% pcs) cannot exceed Sewing Good Output (% pcs).', v_finishing, v_sew;
  END IF;

  IF v_packing > v_finishing THEN
    RAISE EXCEPTION 'WIP sequence blocked: Packing (% pcs) cannot exceed Finishing (% pcs).', v_packing, v_finishing;
  END IF;

  IF v_shipment > v_packing THEN
    RAISE EXCEPTION 'WIP sequence blocked: Shipment (% pcs) cannot exceed Packing (% pcs).', v_shipment, v_packing;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.wip_stage_logs') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_wip_enforce_sequence ON public.wip_stage_logs;
    CREATE TRIGGER trg_wip_enforce_sequence
    BEFORE INSERT OR UPDATE OR DELETE
    ON public.wip_stage_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_wip_stage_sequence();
  END IF;
END $$;

-- =============================================================================
-- GATE 3: ORDER 'Completed' REQUIRES SHIPMENT >= ORDER QTY
-- =============================================================================

CREATE OR REPLACE FUNCTION public.order_shipped_qty(p_order_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_shipped INTEGER := 0;
BEGIN
  IF p_order_id IS NULL OR to_regclass('public.wip_stage_logs') IS NULL THEN
    RETURN 0;
  END IF;
  SELECT COALESCE(SUM(qty), 0)
  INTO v_shipped
  FROM public.wip_stage_logs
  WHERE order_style_id = p_order_id
    AND stage = 'SHIPMENT';
  RETURN v_shipped;
END;
$$;

-- Non-destructive data alignment: orders marked 'Completed' without full shipment revert to active lifecycle state
UPDATE public.orders_styles o
SET status = CASE
      WHEN public.order_has_allocation_and_output(o.id) THEN 'Running'
      WHEN EXISTS (SELECT 1 FROM public.line_loading_plans p WHERE p.order_style_id = o.id) THEN 'Planned'
      WHEN EXISTS (
        SELECT 1
        FROM public.ie_style_standards s
        WHERE s.order_style_id = o.id
          AND (
            s.status = 'APPROVED'
            OR EXISTS (SELECT 1 FROM public.ob_operations op WHERE op.standard_id = s.id)
          )
      ) THEN 'In Planning'
      ELSE 'Open'
    END,
    updated_at = NOW()
WHERE o.status = 'Completed'
  AND public.order_shipped_qty(o.id) < o.qty;

-- Extend orders_styles status trigger to enforce Planned, Running, and Completed rules
CREATE OR REPLACE FUNCTION public.enforce_order_running_rule()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_shipped INTEGER;
BEGIN
  IF NEW.status = 'Planned' THEN
    IF TG_OP = 'INSERT' OR NOT EXISTS (
      SELECT 1 FROM public.line_loading_plans p WHERE p.order_style_id = NEW.id
    ) THEN
      RAISE EXCEPTION 'Order cannot be set to Planned without at least one sewing line allocation.';
    END IF;
  END IF;

  IF NEW.status = 'Running' THEN
    IF TG_OP = 'INSERT' OR NOT public.order_has_allocation_and_output(NEW.id) THEN
      RAISE EXCEPTION 'Order cannot be set to Running without both a line allocation and recorded production output (> 0 pcs).';
    END IF;
  END IF;

  IF NEW.status = 'Completed' THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'New order cannot start as Completed before shipment is recorded.';
    END IF;
    v_shipped := public.order_shipped_qty(NEW.id);
    IF v_shipped < NEW.qty THEN
      RAISE EXCEPTION 'Order cannot be marked Completed until shipped qty (% pcs) meets order qty (% pcs). Log Shipment in WIP Pipeline first.',
        v_shipped, NEW.qty;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Auto-sync order status to/from 'Completed' whenever SHIPMENT logs change
CREATE OR REPLACE FUNCTION public.sync_order_completed_from_shipment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id UUID;
  v_order_qty INTEGER;
  v_cur_status TEXT;
  v_shipped INTEGER;
  v_has_plan BOOLEAN;
  v_has_planning BOOLEAN;
BEGIN
  v_order_id := COALESCE(NEW.order_style_id, OLD.order_style_id);
  IF v_order_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF (TG_OP = 'INSERT' AND NEW.stage <> 'SHIPMENT')
     OR (TG_OP = 'DELETE' AND OLD.stage <> 'SHIPMENT')
     OR (TG_OP = 'UPDATE' AND NEW.stage <> 'SHIPMENT' AND OLD.stage <> 'SHIPMENT') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  SELECT qty, status INTO v_order_qty, v_cur_status
  FROM public.orders_styles
  WHERE id = v_order_id;

  IF NOT FOUND THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  v_shipped := public.order_shipped_qty(v_order_id);

  IF v_order_qty > 0 AND v_shipped >= v_order_qty THEN
    IF v_cur_status IS DISTINCT FROM 'Completed' THEN
      UPDATE public.orders_styles
      SET status = 'Completed', updated_at = NOW()
      WHERE id = v_order_id;
    END IF;
  ELSIF v_cur_status = 'Completed' THEN
    SELECT EXISTS (SELECT 1 FROM public.line_loading_plans WHERE order_style_id = v_order_id)
    INTO v_has_plan;

    SELECT EXISTS (
      SELECT 1
      FROM public.ie_style_standards s
      WHERE s.order_style_id = v_order_id
        AND (
          s.status = 'APPROVED'
          OR EXISTS (SELECT 1 FROM public.ob_operations op WHERE op.standard_id = s.id)
        )
    )
    INTO v_has_planning;

    UPDATE public.orders_styles
    SET status = CASE
          WHEN public.order_has_allocation_and_output(v_order_id) THEN 'Running'
          WHEN v_has_plan THEN 'Planned'
          WHEN v_has_planning THEN 'In Planning'
          ELSE 'Open'
        END,
        updated_at = NOW()
    WHERE id = v_order_id;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.wip_stage_logs') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_wip_sync_order_completed ON public.wip_stage_logs;
    CREATE TRIGGER trg_wip_sync_order_completed
    AFTER INSERT OR UPDATE OR DELETE
    ON public.wip_stage_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_order_completed_from_shipment();
  END IF;
END $$;

-- =============================================================================
-- GATE 4A: HARD BLOCK SAME-DAY FULL_DAY + HOURLY DOUBLE COUNTING
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_production_no_mixed_slot_modes()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.hour_slot = 'FULL_DAY' THEN
    IF EXISTS (
      SELECT 1
      FROM public.hourly_production hp
      WHERE hp.line_id = NEW.line_id
        AND hp.order_style_id = NEW.order_style_id
        AND hp.date = NEW.date
        AND hp.hour_slot <> 'FULL_DAY'
        AND (TG_OP = 'INSERT' OR hp.id <> OLD.id)
    ) THEN
      RAISE EXCEPTION 'Production entry rejected: hourly slot entries already exist for this line, style, and date. Delete hourly rows before logging FULL_DAY.';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM public.hourly_production hp
      WHERE hp.line_id = NEW.line_id
        AND hp.order_style_id = NEW.order_style_id
        AND hp.date = NEW.date
        AND hp.hour_slot = 'FULL_DAY'
        AND (TG_OP = 'INSERT' OR hp.id <> OLD.id)
    ) THEN
      RAISE EXCEPTION 'Production entry rejected: a FULL_DAY summary already exists for this line, style, and date. Delete the FULL_DAY entry before logging hourly slots.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_production_no_mixed_slot_modes ON public.hourly_production;
CREATE TRIGGER trg_production_no_mixed_slot_modes
BEFORE INSERT OR UPDATE
ON public.hourly_production
FOR EACH ROW
EXECUTE FUNCTION public.enforce_production_no_mixed_slot_modes();

-- =============================================================================
-- GATE 4B: HARD BLOCK LINE LOADING WHEN PRE-PRODUCTION RISK OR T&A DELAY EXISTS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_plan_preproduction_gates()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_risk_count INTEGER := 0;
  v_delayed_ta_count INTEGER := 0;
BEGIN
  IF to_regclass('public.risk_analysis_items') IS NOT NULL THEN
    SELECT COUNT(*)
    INTO v_risk_count
    FROM public.risk_analysis_items r
    WHERE r.order_style_id = NEW.order_style_id
      AND (
        r.pattern_status = 'RISK'
        OR r.sample_status = 'RISK'
        OR r.fabrics_status = 'RISK'
        OR r.accessories_status = 'RISK'
        OR r.machines_folders_status = 'RISK'
        OR r.special_ops_status = 'RISK'
        OR r.emb_print_status = 'RISK'
      );

    IF v_risk_count > 0 THEN
      RAISE EXCEPTION 'Line loading blocked: order has unresolved Pre-Production RISK gate(s) in Planning SOPs. Resolve all RISK gates before allocating a sewing line.';
    END IF;
  END IF;

  IF to_regclass('public.ta_milestones') IS NOT NULL THEN
    SELECT COUNT(*)
    INTO v_delayed_ta_count
    FROM public.ta_milestones t
    WHERE t.order_style_id = NEW.order_style_id
      AND t.status = 'DELAYED';

    IF v_delayed_ta_count > 0 THEN
      RAISE EXCEPTION 'Line loading blocked: order has % DELAYED T&A milestone(s) in Planning SOPs. Clear delayed T&A items before allocating a sewing line.', v_delayed_ta_count;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_plans_enforce_preproduction_gates ON public.line_loading_plans;
CREATE TRIGGER trg_plans_enforce_preproduction_gates
BEFORE INSERT OR UPDATE
ON public.line_loading_plans
FOR EACH ROW
EXECUTE FUNCTION public.enforce_plan_preproduction_gates();
