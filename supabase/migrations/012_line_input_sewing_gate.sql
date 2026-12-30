-- =============================================================================
-- Migration 012: Line Input -> Sewing Link Hard Gate (PostgreSQL Enforcement)
-- Non-destructive & idempotent. Does NOT delete any existing rows.
--
-- Completes the 6-stage garments material-flow chain:
--   CUTTING >= INPUT >= SEWING (auto) >= FINISHING >= PACKING >= SHIPMENT
--
-- Rules enforced at database level (applies to Web, Android, RPC & SQL):
-- 1. Sewing Output (hourly_production INSERT / UPDATE):
--    - Cannot log good_qty > 0 if Line Input (wip_stage_logs stage='INPUT') = 0.
--    - Cumulative sewing good_qty per order cannot exceed cumulative Line Input.
--    - Updating an existing sewing entry cannot drop order sewing below logged
--      FINISHING qty.
-- 2. WIP Stage Logs (wip_stage_logs INSERT / UPDATE / DELETE):
--    - Prevents reducing or deleting Line Input below already-logged Sewing
--      output (while still allowing legacy orders with Input < Sewing to add
--      Cutting and Input batches to catch up without deadlock).
-- =============================================================================

-- =============================================================================
-- GATE A: HOURLY / DAILY SEWING OUTPUT REQUIRES SUFFICIENT LINE INPUT
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_production_line_input_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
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

  -- On UPDATE, prevent reducing sewing output below logged Finishing
  IF TG_OP = 'UPDATE' AND v_next_sew_qty < v_finishing_qty THEN
    RAISE EXCEPTION 'Sewing update blocked: total sewing output (% pcs) cannot fall below logged Finishing (% pcs).',
      v_next_sew_qty, v_finishing_qty;
  END IF;

  -- If UPDATE reassigned the row to a different order, protect the old order's Finishing chain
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

DROP TRIGGER IF EXISTS trg_production_enforce_line_input ON public.hourly_production;
CREATE TRIGGER trg_production_enforce_line_input
BEFORE INSERT OR UPDATE
ON public.hourly_production
FOR EACH ROW
EXECUTE FUNCTION public.enforce_production_line_input_gate();

-- =============================================================================
-- GATE B: EXTEND WIP SEQUENCE TRIGGER WITH INPUT >= SEWING PROTECTION
-- (Deadlock-free: allows adding Cutting / Input batches to catch up legacy data,
--  while strictly blocking any edit/delete that reduces Input below Sewing)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_wip_stage_sequence()
RETURNS TRIGGER
LANGUAGE plpgsql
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

  -- Allow cascading deletes when parent order_style is being removed
  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM public.orders_styles o WHERE o.id = v_order_id
  ) THEN
    RETURN OLD;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.qty < 0 THEN
    RAISE EXCEPTION 'WIP stage qty cannot be negative.';
  END IF;

  -- Previous total Line Input for this order (used to detect reductions below Sewing)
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
