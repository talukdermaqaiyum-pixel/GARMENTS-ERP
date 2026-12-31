-- =============================================================================
-- Migration 014: Security Definer Gate Triggers & Atomic actual_hours RPC
-- Non-destructive & idempotent. Does NOT delete any existing rows.
--
-- Fixes:
-- 1. Multi-line RLS Blindness in DB Triggers:
--    Marks cross-row gate triggers as SECURITY DEFINER SET search_path = public
--    so line-scoped supervisors cannot bypass order-wide Line Input, Sewing,
--    Finishing, QC output, or Mixed Slot gates when an order spans multiple lines.
-- 2. Atomic actual_hours Sync in upsert_offline_production_log RPC:
--    Replaces the 12-arg RPC with a backwards-compatible 13-arg signature
--    (p_actual_hours numeric default null) so actual working / OT hours are
--    persisted atomically in one transaction instead of a fragile second PATCH.
-- =============================================================================

-- =============================================================================
-- 1. HARDEN TRIGGER FUNCTIONS WITH SECURITY DEFINER SET search_path = public
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_qc_line_and_output_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

CREATE OR REPLACE FUNCTION public.enforce_production_no_mixed_slot_modes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

CREATE OR REPLACE FUNCTION public.enforce_plan_preproduction_gates()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

CREATE OR REPLACE FUNCTION public.enforce_production_line_input_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_input_qty INTEGER := 0;
  v_other_sew_qty INTEGER := 0;
  v_next_sew_qty INTEGER := 0;
  v_finishing_qty INTEGER := 0;
  v_old_remaining_sew INTEGER := 0;
  v_old_finishing_qty INTEGER := 0;
BEGIN
  IF to_regclass('public.wip_stage_logs') IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN stage = 'INPUT' THEN qty ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN stage = 'FINISHING' THEN qty ELSE 0 END), 0)
  INTO v_input_qty, v_finishing_qty
  FROM public.wip_stage_logs
  WHERE order_style_id = NEW.order_style_id;

  SELECT COALESCE(SUM(hp.good_qty), 0)
  INTO v_other_sew_qty
  FROM public.hourly_production hp
  WHERE hp.order_style_id = NEW.order_style_id
    AND (TG_OP = 'INSERT' OR hp.id <> OLD.id);

  v_next_sew_qty := v_other_sew_qty + NEW.good_qty;

  IF NEW.good_qty > 0 THEN
    IF v_input_qty <= 0 THEN
      RAISE EXCEPTION 'Sewing output blocked: no Line Input has been logged for this style yet. Log Cutting -> Line Input in WIP Pipeline first.';
    END IF;

    IF v_next_sew_qty > v_input_qty THEN
      RAISE EXCEPTION 'Sewing output blocked: cumulative sewing output (% pcs) exceeds Line Input (% pcs). Available Line WIP: % pcs.',
        v_next_sew_qty, v_input_qty, GREATEST(0, v_input_qty - v_other_sew_qty);
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND v_next_sew_qty < v_finishing_qty THEN
    RAISE EXCEPTION 'Sewing update blocked: total sewing output (% pcs) cannot fall below logged Finishing (% pcs).',
      v_next_sew_qty, v_finishing_qty;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.order_style_id IS DISTINCT FROM NEW.order_style_id THEN
    SELECT COALESCE(SUM(qty), 0)
    INTO v_old_finishing_qty
    FROM public.wip_stage_logs
    WHERE order_style_id = OLD.order_style_id
      AND stage = 'FINISHING';

    IF v_old_finishing_qty > 0 THEN
      SELECT COALESCE(SUM(hp.good_qty), 0)
      INTO v_old_remaining_sew
      FROM public.hourly_production hp
      WHERE hp.order_style_id = OLD.order_style_id
        AND hp.id <> OLD.id;

      IF v_old_remaining_sew < v_old_finishing_qty THEN
        RAISE EXCEPTION 'Sewing update blocked: moving this entry drops the previous order sewing output (% pcs) below its Finishing (% pcs).',
          v_old_remaining_sew, v_old_finishing_qty;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_wip_stage_sequence()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order_id UUID;
  v_cut INTEGER := 0;
  v_input INTEGER := 0;
  v_prev_input INTEGER := 0;
  v_sew INTEGER := 0;
  v_finishing INTEGER := 0;
  v_packing INTEGER := 0;
  v_shipment INTEGER := 0;
BEGIN
  v_order_id := COALESCE(NEW.order_style_id, OLD.order_style_id);

  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM public.orders_styles o WHERE o.id = v_order_id
  ) THEN
    RETURN OLD;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.qty < 0 THEN
    RAISE EXCEPTION 'WIP stage qty cannot be negative.';
  END IF;

  SELECT COALESCE(SUM(qty), 0)
  INTO v_prev_input
  FROM public.wip_stage_logs
  WHERE order_style_id = v_order_id
    AND stage = 'INPUT';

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

  IF v_input < v_sew AND v_input < v_prev_input THEN
    RAISE EXCEPTION 'WIP sequence blocked: Line Input (% pcs) cannot fall below Sewing Good Output (% pcs).', v_input, v_sew;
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

-- Restrict direct RPC execution of internal trigger functions
REVOKE ALL ON FUNCTION public.enforce_qc_line_and_output_gate() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_production_no_mixed_slot_modes() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_plan_preproduction_gates() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_production_line_input_gate() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.enforce_wip_stage_sequence() FROM PUBLIC, anon;

-- =============================================================================
-- 2. ATOMIC p_actual_hours IN upsert_offline_production_log
-- =============================================================================

-- Drop legacy 12-arg signature so PostgREST named-parameter resolution is unambiguous
DROP FUNCTION IF EXISTS public.upsert_offline_production_log(
  uuid, uuid, uuid, date, text, integer, integer, integer, integer, uuid, text, integer
);

CREATE OR REPLACE FUNCTION public.upsert_offline_production_log(
  p_client_sync_id uuid,
  p_line_id uuid,
  p_order_style_id uuid,
  p_date date,
  p_hour_slot text,
  p_good_qty integer,
  p_operators integer,
  p_helpers integer,
  p_npt_min integer,
  p_npt_reason_id uuid,
  p_remarks text,
  p_base_version integer,
  p_actual_hours numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  existing_row public.hourly_production;
  role_name text;
  v_actual_hours numeric(4,2);
BEGIN
  role_name := public.current_user_role();
  IF role_name NOT IN ('admin', 'supervisor') OR NOT public.has_line_access(p_line_id) THEN
    RAISE EXCEPTION 'Unauthorized for line production entry';
  END IF;

  IF p_actual_hours IS NOT NULL AND (p_actual_hours <= 0 OR p_actual_hours > 24) THEN
    RAISE EXCEPTION 'Invalid actual_hours (%): must be between 0 (exclusive) and 24.', p_actual_hours;
  END IF;
  v_actual_hours := p_actual_hours;

  SELECT * INTO existing_row
  FROM public.hourly_production
  WHERE client_sync_id = p_client_sync_id;

  IF FOUND THEN
    IF existing_row.good_qty = p_good_qty
       AND existing_row.operators = p_operators
       AND existing_row.helpers = p_helpers
       AND existing_row.npt_min = p_npt_min
       AND existing_row.actual_hours IS NOT DISTINCT FROM v_actual_hours THEN
      RETURN jsonb_build_object('status', 'DUPLICATE', 'version', existing_row.version, 'id', existing_row.id);
    END IF;
    RETURN jsonb_build_object('status', 'CONFLICT', 'server_row', to_jsonb(existing_row));
  END IF;

  SELECT * INTO existing_row
  FROM public.hourly_production
  WHERE line_id = p_line_id
    AND order_style_id = p_order_style_id
    AND date = p_date
    AND hour_slot = p_hour_slot;

  IF FOUND THEN
    IF existing_row.version <> p_base_version THEN
      RETURN jsonb_build_object('status', 'CONFLICT', 'server_row', to_jsonb(existing_row));
    END IF;
    UPDATE public.hourly_production
       SET good_qty = p_good_qty,
           operators = p_operators,
           helpers = p_helpers,
           npt_min = p_npt_min,
           npt_reason_id = p_npt_reason_id,
           remarks = COALESCE(p_remarks, ''),
           actual_hours = v_actual_hours,
           version = version + 1,
           updated_at = NOW()
     WHERE id = existing_row.id
     RETURNING * INTO existing_row;
    RETURN jsonb_build_object('status', 'INSERTED', 'version', existing_row.version, 'id', existing_row.id);
  END IF;

  INSERT INTO public.hourly_production (
    client_sync_id, line_id, order_style_id, date, hour_slot,
    good_qty, operators, helpers, npt_min, npt_reason_id, remarks, actual_hours, version
  ) VALUES (
    p_client_sync_id, p_line_id, p_order_style_id, p_date, p_hour_slot,
    p_good_qty, p_operators, p_helpers, p_npt_min, p_npt_reason_id, COALESCE(p_remarks, ''), v_actual_hours, 1
  ) RETURNING * INTO existing_row;

  RETURN jsonb_build_object('status', 'INSERTED', 'version', existing_row.version, 'id', existing_row.id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.upsert_offline_production_log(
  uuid, uuid, uuid, date, text, integer, integer, integer, integer, uuid, text, integer, numeric
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_offline_production_log(
  uuid, uuid, uuid, date, text, integer, integer, integer, integer, uuid, text, integer, numeric
) TO authenticated;
