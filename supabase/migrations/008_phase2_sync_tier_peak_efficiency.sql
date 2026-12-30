-- =============================================================================
-- Migration 008 (Phase 2): Unified Calculation Engine — Tier Peak Efficiency
-- Non-destructive & idempotent. Does NOT delete any rows.
--
-- Rules enforced:
-- 1. Peak plan efficiency by complexity tier:
--      BASIC         -> 65%
--      SEMI_CRITICAL -> 55%
--      CRITICAL      -> 50%
--    (Fallback by SMV if complexity is null/unknown: <=14 -> 65, <=20 -> 55, >20 -> 50)
-- 2. Daily target = floor(manpower * shift_minutes * (efficiency / 100) * (curve / 100) / smv)
-- 3. Backfills existing ie_style_standards.target_eff (fixes ST-1047 72% -> 55%)
--    and keeps target_eff synchronized automatically via triggers.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.peak_plan_eff_by_tier(
  p_complexity TEXT,
  p_smv NUMERIC DEFAULT NULL
)
RETURNS NUMERIC
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_norm TEXT;
BEGIN
  v_norm := UPPER(REPLACE(REPLACE(TRIM(COALESCE(p_complexity, '')), '-', '_'), ' ', '_'));
  IF v_norm = 'BASIC' THEN
    RETURN 65;
  ELSIF v_norm IN ('SEMI_CRITICAL', 'SEMICRITICAL', 'SEMI_CRIT') THEN
    RETURN 55;
  ELSIF v_norm = 'CRITICAL' THEN
    RETURN 50;
  END IF;

  IF p_smv IS NOT NULL AND p_smv > 0 THEN
    IF p_smv <= 14 THEN
      RETURN 65;
    ELSIF p_smv <= 20 THEN
      RETURN 55;
    ELSE
      RETURN 50;
    END IF;
  END IF;

  RETURN 55;
END;
$$;

CREATE OR REPLACE FUNCTION public.daily_target_from_minutes(
  p_manpower INTEGER,
  p_shift_minutes NUMERIC,
  p_eff_pct NUMERIC,
  p_smv NUMERIC,
  p_curve_pct NUMERIC DEFAULT 100
)
RETURNS INTEGER
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_manpower IS NULL OR p_manpower <= 0
     OR p_shift_minutes IS NULL OR p_shift_minutes <= 0
     OR p_eff_pct IS NULL OR p_eff_pct <= 0
     OR p_smv IS NULL OR p_smv <= 0
     OR p_curve_pct IS NULL OR p_curve_pct <= 0 THEN
    RETURN 0;
  END IF;

  RETURN FLOOR(
    ((p_manpower * p_shift_minutes * (p_eff_pct / 100.0) * (p_curve_pct / 100.0)) / p_smv) + 0.000000001
  )::INTEGER;
END;
$$;

-- 1) Backfill existing ie_style_standards.target_eff to match order complexity tier
UPDATE public.ie_style_standards s
SET target_eff = public.peak_plan_eff_by_tier(o.complexity, s.smv)
FROM public.orders_styles o
WHERE o.id = s.order_style_id
  AND s.target_eff IS DISTINCT FROM public.peak_plan_eff_by_tier(o.complexity, s.smv);

-- 2) Trigger on ie_style_standards: always align target_eff with linked order complexity tier
CREATE OR REPLACE FUNCTION public.trg_sync_standard_tier_eff()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_complexity TEXT;
BEGIN
  SELECT o.complexity
  INTO v_complexity
  FROM public.orders_styles o
  WHERE o.id = NEW.order_style_id;

  NEW.target_eff := public.peak_plan_eff_by_tier(v_complexity, NEW.smv);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ie_standards_sync_tier_eff ON public.ie_style_standards;
CREATE TRIGGER trg_ie_standards_sync_tier_eff
BEFORE INSERT OR UPDATE OF order_style_id, smv, target_eff
ON public.ie_style_standards
FOR EACH ROW
EXECUTE FUNCTION public.trg_sync_standard_tier_eff();

-- 3) Trigger on orders_styles: when order complexity tier changes, update linked standards
CREATE OR REPLACE FUNCTION public.trg_sync_order_complexity_to_standards()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.complexity IS DISTINCT FROM OLD.complexity THEN
    UPDATE public.ie_style_standards
    SET target_eff = public.peak_plan_eff_by_tier(NEW.complexity, smv)
    WHERE order_style_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_sync_complexity_eff ON public.orders_styles;
CREATE TRIGGER trg_orders_sync_complexity_eff
AFTER UPDATE OF complexity
ON public.orders_styles
FOR EACH ROW
EXECUTE FUNCTION public.trg_sync_order_complexity_to_standards();
