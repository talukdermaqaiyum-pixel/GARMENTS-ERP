-- =============================================================================
-- Migration 013: Daily Actual Working Hours / OT Hours Tracking (Gap #4)
-- Non-destructive & idempotent. Does NOT delete or alter existing values.
--
-- Adds optional `actual_hours` column to `public.hourly_production` so FULL_DAY
-- summary logs can record true hours worked (e.g. 8h regular, 10h, 11h, 12h OT)
-- instead of always assuming the line's default shift hours.
-- NULL falls back seamlessly to shift.net_hours (FULL_DAY) or 1h (hourly slot).
-- =============================================================================

ALTER TABLE public.hourly_production
  ADD COLUMN IF NOT EXISTS actual_hours numeric(4,2)
  CHECK (actual_hours IS NULL OR (actual_hours > 0 AND actual_hours <= 24));

COMMENT ON COLUMN public.hourly_production.actual_hours IS
  'Actual working hours (incl. OT) for this production log entry. NULL falls back to shift net_hours for FULL_DAY or 1.0h for hourly slots.';
