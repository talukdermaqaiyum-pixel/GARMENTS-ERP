-- =============================================================================
-- Migration 020: Fix "Database error saving new user" on Supabase Auth Sign-Up
-- Non-destructive & idempotent. Safe to run multiple times in Supabase SQL Editor.
--
-- Fixes all common PostgreSQL causes behind GoTrue's
-- "Database error saving new user" (HTTP 500 unexpected_failure):
--   1. Case/orphan email collisions on public.profiles(email) UNIQUE constraint
--      (old handle_new_auth_user only had ON CONFLICT (user_id) DO NOTHING).
--   2. Missing/blank email or full_name metadata during sign-up / OAuth.
--   3. Missing USAGE/EXECUTE grants for supabase_auth_admin or drifted
--      search_path on SECURITY DEFINER trigger functions.
--   4. log_audit_event() assuming every audited table has an `id` field
--      (now safely reads `id` or `user_id` via JSONB).
--   5. Backfills missing inactive `viewer` profiles for any auth.users created
--      while the trigger was broken.
-- =============================================================================

-- 1. Ensure public.profiles has expected defaults (non-destructive)
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles ALTER COLUMN full_name SET DEFAULT '';
    ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'viewer';
    ALTER TABLE public.profiles ALTER COLUMN active SET DEFAULT false;
  END IF;
END $$;

-- 2. Harden log_audit_event() so inserts during Auth sign-up never crash
CREATE OR REPLACE FUNCTION public.log_audit_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_row jsonb;
  rec_id uuid;
  v_actor uuid;
BEGIN
  v_row := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;

  BEGIN
    rec_id := COALESCE(
      NULLIF(v_row->>'id', '')::uuid,
      NULLIF(v_row->>'user_id', '')::uuid,
      gen_random_uuid()
    );
  EXCEPTION WHEN invalid_text_representation THEN
    rec_id := gen_random_uuid();
  END;

  BEGIN
    v_actor := auth.uid();
  EXCEPTION WHEN others THEN
    v_actor := NULL;
  END;

  INSERT INTO public.audit_logs (table_name, record_id, action, old_value, new_value, changed_by)
  VALUES (
    TG_TABLE_NAME,
    rec_id,
    TG_OP,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END,
    v_actor
  );

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

-- 3. Harden handle_new_auth_user() against email collisions & blank metadata
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_email text;
  v_name text;
BEGIN
  v_email := NULLIF(lower(btrim(COALESCE(NEW.email, ''))), '');
  IF v_email IS NULL THEN
    -- Skip profile creation if auth record has no email (e.g., phone-only)
    RETURN NEW;
  END IF;

  v_name := COALESCE(
    NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'full_name', '')), ''),
    NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'name', '')), ''),
    NULLIF(split_part(v_email, '@', 1), ''),
    'User'
  );

  -- Clean up orphan profile rows (same email, but old auth.users row no longer exists)
  -- Never touches profiles belonging to an existing live auth.users record!
  DELETE FROM public.profiles p
   WHERE lower(p.email) = v_email
     AND p.user_id <> NEW.id
     AND NOT EXISTS (
       SELECT 1 FROM auth.users u WHERE u.id = p.user_id
     );

  -- Insert strictly as inactive viewer (cannot self-promote via sign-up metadata).
  -- ON CONFLICT DO NOTHING safely handles both user_id and email uniqueness without crashing.
  INSERT INTO public.profiles (user_id, email, full_name, role, active)
  VALUES (NEW.id, v_email, v_name, 'viewer', false)
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

-- 4. Re-bind auth.users trigger cleanly (and remove legacy conflicting trigger)
DROP TRIGGER IF EXISTS t_new_user ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 5. Ensure supabase_auth_admin can invoke the trigger (while blocking anon/authenticated)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
    GRANT EXECUTE ON FUNCTION public.handle_new_auth_user() TO supabase_auth_admin;
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

-- 6. Safe backfill: create pending viewer profiles for any existing auth.users lacking one
INSERT INTO public.profiles (user_id, email, full_name, role, active)
SELECT
  u.id,
  lower(btrim(u.email)),
  COALESCE(
    NULLIF(btrim(COALESCE(u.raw_user_meta_data->>'full_name', '')), ''),
    NULLIF(btrim(COALESCE(u.raw_user_meta_data->>'name', '')), ''),
    split_part(lower(btrim(u.email)), '@', 1)
  ),
  'viewer',
  false
FROM auth.users u
WHERE u.email IS NOT NULL
  AND btrim(u.email) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.user_id = u.id
        OR lower(p.email) = lower(btrim(u.email))
  )
ON CONFLICT DO NOTHING;
