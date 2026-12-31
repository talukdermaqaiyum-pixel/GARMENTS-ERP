-- =============================================================================
-- Migration 015: QC Reject Deduction in WIP Finishing Cap (Deadlock-Free)
-- Non-destructive & idempotent. Does NOT delete or alter any existing rows.
--
-- Aligns PostgreSQL WIP sequence validation with Garments IE reality:
--   FINISHING <= GREATEST(0, SEWING_GOOD_QTY - QC_REJECT_QTY)
--
-- Deadlock-free for legacy data:
--   Only blocks INSERT/UPDATE that increases Finishing above net sewing qty
--   (never blocks unrelated stages or edits/deletes that reduce Finishing).
-- Preserves SECURITY DEFINER SET search_path = public from Migration 014.
-- =============================================================================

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
  v_qc_reject INTEGER := 0;
  v_net_sew INTEGER := 0;
  v_finishing INTEGER := 0;
  v_prev_finishing INTEGER := 0;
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

  SELECT
    COALESCE(SUM(CASE WHEN stage = 'INPUT' THEN qty ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN stage = 'FINISHING' THEN qty ELSE 0 END), 0)
  INTO v_prev_input, v_prev_finishing
  FROM public.wip_stage_logs
  WHERE order_style_id = v_order_id;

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

  SELECT COALESCE(SUM(q.reject_qty), 0)
  INTO v_qc_reject
  FROM public.qc_inspections q
  WHERE q.order_style_id = v_order_id;

  v_net_sew := GREATEST(0, v_sew - v_qc_reject);

  IF v_input > v_cut THEN
    RAISE EXCEPTION 'WIP sequence blocked: Line Input (% pcs) cannot exceed Cutting (% pcs).', v_input, v_cut;
  END IF;

  IF v_input < v_sew AND v_input < v_prev_input THEN
    RAISE EXCEPTION 'WIP sequence blocked: Line Input (% pcs) cannot fall below Sewing Good Output (% pcs).', v_input, v_sew;
  END IF;

  IF v_finishing > v_net_sew AND v_finishing > v_prev_finishing THEN
    IF v_qc_reject > 0 THEN
      RAISE EXCEPTION 'WIP sequence blocked: Finishing (% pcs) cannot exceed Net Sewing (% pcs = % Good - % QC Reject).',
        v_finishing, v_net_sew, v_sew, v_qc_reject;
    ELSE
      RAISE EXCEPTION 'WIP sequence blocked: Finishing (% pcs) cannot exceed Sewing Good Output (% pcs).',
        v_finishing, v_sew;
    END IF;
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

REVOKE ALL ON FUNCTION public.enforce_wip_stage_sequence() FROM PUBLIC, anon;
