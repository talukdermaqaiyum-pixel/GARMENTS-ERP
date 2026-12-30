-- =============================================================================
-- Migration 009 (Phase 3): Workflow Rules Enforced in PostgreSQL
-- Non-destructive & idempotent. Does NOT delete any rows.
--
-- Rules enforced at database level (applies to Web, Android, RPC & direct SQL):
-- 1. SMV cannot be approved without OB operations; header SMV = sum of operations.
--    Currently APPROVED standards with 0 operations are moved back to DRAFT.
-- 2. Production entry (hourly or FULL_DAY) is only allowed for a style allocated
--    to that sewing line in line_loading_plans.
-- 3. An order cannot be 'Running' without both a line allocation and logged
--    production output (SUM(good_qty) > 0). Currently 'Running' orders that
--    fail this check are moved back to Planned / In Planning / Open.
-- =============================================================================

-- =============================================================================
-- RULE 1: OB OPERATIONS <-> IE STYLE STANDARDS (SUM & APPROVAL GATE)
-- =============================================================================

-- 1A. Non-destructive data alignment: sync header SMV to sum of operations
UPDATE public.ie_style_standards s
SET smv = ROUND(agg.op_sum, 4),
    updated_at = NOW()
FROM (
  SELECT standard_id, COUNT(*) AS op_count, COALESCE(SUM(smv), 0) AS op_sum
  FROM public.ob_operations
  GROUP BY standard_id
) agg
WHERE agg.standard_id = s.id
  AND agg.op_count > 0
  AND agg.op_sum > 0
  AND s.smv IS DISTINCT FROM ROUND(agg.op_sum, 4);

-- 1B. Non-destructive data repair: move currently APPROVED standards with 0 operations back to DRAFT
UPDATE public.ie_style_standards s
SET status = 'DRAFT',
    approved_by = NULL,
    approved_at = NULL,
    updated_at = NOW()
WHERE s.status = 'APPROVED'
  AND NOT EXISTS (
    SELECT 1
    FROM public.ob_operations op
    WHERE op.standard_id = s.id
  );

-- 1C. Keep header SMV = sum of operations & block approval with 0 operations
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
    IF v_op_count = 0 OR v_op_sum <= 0 THEN
      RAISE EXCEPTION 'SMV cannot be approved without operations. Add Operation Breakdown (OB) operations first.';
    END IF;
    NEW.smv := ROUND(v_op_sum, 4);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ie_standards_enforce_ob_approval ON public.ie_style_standards;
CREATE TRIGGER trg_ie_standards_enforce_ob_approval
BEFORE INSERT OR UPDATE
ON public.ie_style_standards
FOR EACH ROW
EXECUTE FUNCTION public.enforce_ie_standard_ob_rules();

-- 1D. Whenever ob_operations change, sync header SMV = sum(ops) and reset standard to DRAFT
CREATE OR REPLACE FUNCTION public.sync_standard_from_ob_operations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_std_id UUID;
  v_op_count INTEGER;
  v_op_sum NUMERIC;
BEGIN
  IF TG_OP IN ('DELETE', 'UPDATE') THEN
    v_std_id := OLD.standard_id;
    SELECT COUNT(*), COALESCE(SUM(smv), 0)
    INTO v_op_count, v_op_sum
    FROM public.ob_operations
    WHERE standard_id = v_std_id;

    IF v_op_count > 0 AND v_op_sum > 0 THEN
      UPDATE public.ie_style_standards
      SET smv = ROUND(v_op_sum, 4),
          status = 'DRAFT',
          approved_by = NULL,
          approved_at = NULL,
          updated_at = NOW()
      WHERE id = v_std_id;
    ELSE
      UPDATE public.ie_style_standards
      SET status = 'DRAFT',
          approved_by = NULL,
          approved_at = NULL,
          updated_at = NOW()
      WHERE id = v_std_id;
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') AND (TG_OP = 'INSERT' OR NEW.standard_id IS DISTINCT FROM OLD.standard_id) THEN
    v_std_id := NEW.standard_id;
    SELECT COUNT(*), COALESCE(SUM(smv), 0)
    INTO v_op_count, v_op_sum
    FROM public.ob_operations
    WHERE standard_id = v_std_id;

    IF v_op_count > 0 AND v_op_sum > 0 THEN
      UPDATE public.ie_style_standards
      SET smv = ROUND(v_op_sum, 4),
          status = 'DRAFT',
          approved_by = NULL,
          approved_at = NULL,
          updated_at = NOW()
      WHERE id = v_std_id;
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_ob_operations_sync_standard ON public.ob_operations;
CREATE TRIGGER trg_ob_operations_sync_standard
AFTER INSERT OR UPDATE OR DELETE
ON public.ob_operations
FOR EACH ROW
EXECUTE FUNCTION public.sync_standard_from_ob_operations();

-- =============================================================================
-- RULE 2: PRODUCTION ENTRY ONLY FOR A STYLE ALLOCATED TO THAT LINE
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_production_line_allocation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.line_loading_plans p
    WHERE p.line_id = NEW.line_id
      AND p.order_style_id = NEW.order_style_id
  ) THEN
    RAISE EXCEPTION 'Production entry rejected: style is not allocated to this sewing line in Line Loading Plans.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_production_require_line_allocation ON public.hourly_production;
CREATE TRIGGER trg_production_require_line_allocation
BEFORE INSERT OR UPDATE
ON public.hourly_production
FOR EACH ROW
EXECUTE FUNCTION public.enforce_production_line_allocation();

-- =============================================================================
-- RULE 3: AN ORDER CANNOT BE 'Running' WITHOUT ALLOCATION AND OUTPUT (> 0)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.order_has_allocation_and_output(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.line_loading_plans p
    WHERE p.order_style_id = p_order_id
  )
  AND COALESCE((
    SELECT SUM(hp.good_qty)
    FROM public.hourly_production hp
    WHERE hp.order_style_id = p_order_id
  ), 0) > 0;
$$;

-- 3A. Non-destructive data repair: move invalid 'Running' orders back to Planned / In Planning / Open
UPDATE public.orders_styles o
SET status = CASE
      WHEN EXISTS (
        SELECT 1 FROM public.line_loading_plans p WHERE p.order_style_id = o.id
      ) THEN 'Planned'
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
WHERE o.status = 'Running'
  AND NOT public.order_has_allocation_and_output(o.id);

-- 3B. Enforce on INSERT / UPDATE of orders_styles.status
CREATE OR REPLACE FUNCTION public.enforce_order_running_rule()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'Running' THEN
    IF TG_OP = 'INSERT' OR NOT public.order_has_allocation_and_output(NEW.id) THEN
      RAISE EXCEPTION 'Order cannot be set to Running without both a line allocation and recorded production output (> 0 pcs).';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_enforce_running_rule ON public.orders_styles;
CREATE TRIGGER trg_orders_enforce_running_rule
BEFORE INSERT OR UPDATE OF status
ON public.orders_styles
FOR EACH ROW
EXECUTE FUNCTION public.enforce_order_running_rule();

-- 3C. Re-check 'Running' orders whenever allocations or production rows are removed/zeroed
CREATE OR REPLACE FUNCTION public.recheck_running_order_status(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cur_status TEXT;
  v_has_plan BOOLEAN;
  v_has_planning BOOLEAN;
BEGIN
  IF p_order_id IS NULL THEN
    RETURN;
  END IF;

  SELECT status INTO v_cur_status FROM public.orders_styles WHERE id = p_order_id;
  IF v_cur_status IS DISTINCT FROM 'Running' THEN
    RETURN;
  END IF;

  IF public.order_has_allocation_and_output(p_order_id) THEN
    RETURN;
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.line_loading_plans WHERE order_style_id = p_order_id)
  INTO v_has_plan;

  SELECT EXISTS (
    SELECT 1
    FROM public.ie_style_standards s
    WHERE s.order_style_id = p_order_id
      AND (
        s.status = 'APPROVED'
        OR EXISTS (SELECT 1 FROM public.ob_operations op WHERE op.standard_id = s.id)
      )
  )
  INTO v_has_planning;

  UPDATE public.orders_styles
  SET status = CASE
        WHEN v_has_plan THEN 'Planned'
        WHEN v_has_planning THEN 'In Planning'
        ELSE 'Open'
      END,
      updated_at = NOW()
  WHERE id = p_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_recheck_running_from_child()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'UPDATE') THEN
    PERFORM public.recheck_running_order_status(OLD.order_style_id);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.order_style_id IS DISTINCT FROM OLD.order_style_id THEN
    PERFORM public.recheck_running_order_status(NEW.order_style_id);
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_plans_recheck_running_order ON public.line_loading_plans;
CREATE TRIGGER trg_plans_recheck_running_order
AFTER DELETE OR UPDATE OF order_style_id
ON public.line_loading_plans
FOR EACH ROW
EXECUTE FUNCTION public.trg_recheck_running_from_child();

DROP TRIGGER IF EXISTS trg_prod_recheck_running_order ON public.hourly_production;
CREATE TRIGGER trg_prod_recheck_running_order
AFTER DELETE OR UPDATE OF order_style_id, good_qty
ON public.hourly_production
FOR EACH ROW
EXECUTE FUNCTION public.trg_recheck_running_from_child();
