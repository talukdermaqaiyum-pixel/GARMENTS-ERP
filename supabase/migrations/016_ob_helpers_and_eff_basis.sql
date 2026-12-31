-- 016_ob_helpers_and_eff_basis.sql
-- Adds TMS OB template columns (helpers, remarks) to ob_operations
-- and introduces a singleton factory_settings table for Admin-controlled
-- Efficiency Basis (HELPER_INCLUSIVE vs OPERATOR_ONLY) & Feeding Time (COT) cap.

ALTER TABLE public.ob_operations
  ADD COLUMN IF NOT EXISTS helpers integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS remarks text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.factory_settings (
  id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  efficiency_basis text NOT NULL DEFAULT 'HELPER_INCLUSIVE'
    CHECK (efficiency_basis IN ('HELPER_INCLUSIVE', 'OPERATOR_ONLY')),
  default_cot_cap_min integer NOT NULL DEFAULT 90
    CHECK (default_cot_cap_min >= 0 AND default_cot_cap_min <= 480),
  updated_by uuid NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.factory_settings (id, efficiency_basis, default_cot_cap_min)
VALUES ('default', 'HELPER_INCLUSIVE', 90)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.factory_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS factory_settings_select ON public.factory_settings;
CREATE POLICY factory_settings_select
  ON public.factory_settings FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS factory_settings_admin_write ON public.factory_settings;
CREATE POLICY factory_settings_admin_write
  ON public.factory_settings FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid() AND p.active = true AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid() AND p.active = true AND p.role = 'admin'
    )
  );
