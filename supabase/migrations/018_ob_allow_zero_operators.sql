-- 018_ob_allow_zero_operators.sql
-- Allows standalone Helper (H/P) or Ironman operations with Op = 0,
-- while enforcing total headcount (Op + H/P + Iron) >= 1 per row.

ALTER TABLE public.ob_operations
  ADD COLUMN IF NOT EXISTS helpers integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ironmen integer NOT NULL DEFAULT 0;

ALTER TABLE public.ob_operations
  DROP CONSTRAINT IF EXISTS ob_operations_workers_check;

ALTER TABLE public.ob_operations
  DROP CONSTRAINT IF EXISTS ob_operations_manpower_check;

ALTER TABLE public.ob_operations
  ADD CONSTRAINT ob_operations_workers_check CHECK (workers >= 0);

ALTER TABLE public.ob_operations
  ADD CONSTRAINT ob_operations_manpower_check CHECK ((workers + helpers + ironmen) >= 1);
