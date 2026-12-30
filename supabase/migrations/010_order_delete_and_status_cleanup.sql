-- =============================================================================
-- Migration 010: Safe Order Delete Cascade + Unallocated 'Planned' Status Guard
-- Non-destructive & idempotent. Does NOT delete any existing rows.
--
-- Fixes:
-- 1. Allows deleting orders cleanly without FK violation on ie_style_standards
--    or line_loading_plans (ON DELETE CASCADE for planning/IE shells while
--    keeping hourly_production and qc_inspections ON DELETE RESTRICT for floor
--    audit safety).
-- 2. Allows planners to delete DRAFT IE standards when deleting their own
--    unallocated orders (APPROVED standards remain admin/ie only).
-- 3. Moves legacy 'Planned' orders that have 0 line_loading_plans back to
--    'In Planning' / 'Open' and prevents setting status = 'Planned' without
--    at least one line allocation.
-- =============================================================================

-- 1. Replace RESTRICT with CASCADE on planning/IE child FKs pointing to orders_styles
ALTER TABLE public.ie_style_standards
  DROP CONSTRAINT IF EXISTS ie_style_standards_order_style_id_fkey;
ALTER TABLE public.ie_style_standards
  ADD CONSTRAINT ie_style_standards_order_style_id_fkey
  FOREIGN KEY (order_style_id)
  REFERENCES public.orders_styles(id)
  ON DELETE CASCADE;

ALTER TABLE public.line_loading_plans
  DROP CONSTRAINT IF EXISTS line_loading_plans_order_style_id_fkey;
ALTER TABLE public.line_loading_plans
  ADD CONSTRAINT line_loading_plans_order_style_id_fkey
  FOREIGN KEY (order_style_id)
  REFERENCES public.orders_styles(id)
  ON DELETE CASCADE;

ALTER TABLE public.line_loading_plans
  DROP CONSTRAINT IF EXISTS line_loading_plans_standard_id_fkey;
ALTER TABLE public.line_loading_plans
  ADD CONSTRAINT line_loading_plans_standard_id_fkey
  FOREIGN KEY (standard_id)
  REFERENCES public.ie_style_standards(id)
  ON DELETE CASCADE;

-- 2. Allow planner to delete DRAFT IE standards (so deleting a draft order does not fail RLS)
DROP POLICY IF EXISTS "ie_std_delete" ON public.ie_style_standards;
CREATE POLICY "ie_std_delete" ON public.ie_style_standards
  FOR DELETE TO authenticated
  USING (
    public.current_user_role() IN ('admin', 'ie')
    OR (public.current_user_role() = 'planner' AND status = 'DRAFT')
  );

-- 3. Non-destructive status cleanup: an order with 0 line_loading_plans cannot be 'Planned'
UPDATE public.orders_styles o
SET status = CASE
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
WHERE o.status = 'Planned'
  AND NOT EXISTS (
    SELECT 1
    FROM public.line_loading_plans p
    WHERE p.order_style_id = o.id
  );

-- 4. Extend status guard trigger to enforce both 'Planned' (needs allocation) and 'Running' (needs allocation + output)
CREATE OR REPLACE FUNCTION public.enforce_order_running_rule()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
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

  RETURN NEW;
END;
$$;

-- 5. Also downgrade 'Planned' -> 'In Planning'/'Open' if its last line_loading_plan is deleted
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
  IF v_cur_status NOT IN ('Running', 'Planned') THEN
    RETURN;
  END IF;

  IF v_cur_status = 'Running' AND public.order_has_allocation_and_output(p_order_id) THEN
    RETURN;
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.line_loading_plans WHERE order_style_id = p_order_id)
  INTO v_has_plan;

  IF v_cur_status = 'Planned' AND v_has_plan THEN
    RETURN;
  END IF;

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
