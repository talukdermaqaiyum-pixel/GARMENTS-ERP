-- =============================================================================
-- Migration 019: Allow Quick SMV Mode Approval (Without Dummy OB Rows)
-- Non-destructive & idempotent.
--
-- Fixes conflict between Quick SMV Mode and Migration 009 Rule 1:
--  - If OB operations exist (count > 0), header SMV stays locked to SUM(OB).
--  - If NO OB operations exist (Quick SMV Mode), allow APPROVED when SMV > 0.
--  - Still blocks APPROVED if SMV is NULL or <= 0.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_ie_standard_ob_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_op_count INTEGER;
  v_op_sum NUMERIC;
BEGIN
  SELECT COUNT(*), COALESCE(SUM(smv), 0)
  INTO v_op_count, v_op_sum
  FROM public.ob_operations
  WHERE standard_id = NEW.id;

  IF v_op_count > 0 AND v_op_sum > 0 THEN
    NEW.smv := ROUND(v_op_sum, 4);
  END IF;

  IF NEW.status = 'APPROVED' THEN
    IF v_op_count > 0 AND v_op_sum > 0 THEN
      NEW.smv := ROUND(v_op_sum, 4);
    ELSIF NEW.smv IS NULL OR NEW.smv <= 0 THEN
      RAISE EXCEPTION 'SMV cannot be approved without a valid Total SMV (> 0). Enter Quick SMV or add Operation Breakdown (OB) operations first.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
