-- 017_ob_ironmen.sql
-- Adds Ironman headcount column to ob_operations for TMS Operation Bulletin parity.

ALTER TABLE public.ob_operations
  ADD COLUMN IF NOT EXISTS ironmen integer NOT NULL DEFAULT 0;
