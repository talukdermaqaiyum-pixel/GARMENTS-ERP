-- =============================================================================
-- Migration 021: Owner / Super Admin Role, Admin Limits & Factory License Lock
-- Non-destructive & idempotent. Safe to run multiple times in Supabase SQL Editor.
--
-- Features:
--   1. Adds 'super_admin' (Owner) role above 'admin' (Factory Admin).
--   2. Automatically promotes owner email `talukdermaqaiyum@gmail.com` to super_admin.
--   3. Enforces inside PostgreSQL RLS + Trigger:
--        - Regular `admin` CANNOT see, edit, demote, or deactivate `super_admin`.
--        - Regular `admin` CANNOT promote anyone to `admin` or `super_admin`.
--        - Regular `admin` CANNOT demote or deactivate other `admin` accounts.
--        - Regular `admin` CAN only manage planner, ie, supervisor, qc, viewer.
--        - Only `super_admin` can manage `admin` accounts & factory license status.
--   4. Adds 1-click Factory Access Pause/Resume lock on `public.factory_settings`:
--        - `factory_active` (true/false) + `suspended_reason` (text).
--        - When `factory_active = false`, ALL non-super_admin users lose DB access
--          immediately on BOTH Web Portal and Android App via RLS.
--   5. Keeps `public.current_user_role()` returning 'admin' for `super_admin`
--      so all existing RLS policies from migrations 007-020 keep working seamlessly.
-- =============================================================================

-- 1. Allow 'super_admin' in public.profiles.role CHECK constraint
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
     WHERE nsp.nspname = 'public'
       AND rel.relname = 'profiles'
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;

  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_role_check
    CHECK (role IN ('super_admin', 'admin', 'planner', 'ie', 'supervisor', 'qc', 'viewer'));
END $$;

-- 2. Add Factory License / Subscription Lock columns to singleton factory_settings
ALTER TABLE public.factory_settings
  ADD COLUMN IF NOT EXISTS factory_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS suspended_reason text NOT NULL DEFAULT '';

INSERT INTO public.factory_settings (id, efficiency_basis, default_cot_cap_min, factory_active, suspended_reason)
VALUES ('default', 'HELPER_INCLUSIVE', 90, true, '')
ON CONFLICT (id) DO NOTHING;

-- 3. Core SECURITY DEFINER helpers
CREATE OR REPLACE FUNCTION public.raw_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
    FROM public.profiles
   WHERE user_id = auth.uid()
     AND active = true
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1
         FROM public.profiles
        WHERE user_id = auth.uid()
          AND active = true
          AND role = 'super_admin'
     );
$$;

CREATE OR REPLACE FUNCTION public.is_factory_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT factory_active FROM public.factory_settings WHERE id = 'default' LIMIT 1),
    true
  );
$$;

-- Active user check: blocks ALL non-super_admin users immediately when factory is suspended
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1
         FROM public.profiles
        WHERE user_id = auth.uid()
          AND active = true
     )
     AND (
       public.is_super_admin()
       OR public.is_factory_active()
     );
$$;

-- Effective role for RLS policies:
--   - Maps 'super_admin' -> 'admin' so all existing admin RLS policies remain intact.
--   - Returns NULL for all non-super_admin users when factory is suspended.
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.is_super_admin() THEN 'admin'
    WHEN NOT public.is_factory_active() THEN NULL
    ELSE (
      SELECT role
        FROM public.profiles
       WHERE user_id = auth.uid()
         AND active = true
       LIMIT 1
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.has_line_access(target_line uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.is_super_admin() THEN true
    WHEN NOT public.is_active_user() THEN false
    WHEN public.current_user_role() IN ('admin', 'planner', 'ie', 'viewer') THEN true
    ELSE EXISTS (
      SELECT 1
        FROM public.user_lines
       WHERE user_id = auth.uid()
         AND line_id = target_line
    )
  END;
$$;

-- Grant execute strictly to authenticated (never anon/public)
REVOKE EXECUTE ON FUNCTION public.raw_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.raw_user_role() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_factory_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_factory_active() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.has_line_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_line_access(uuid) TO authenticated;

-- 4. Strictly enforce hierarchy on profile role / activation changes
CREATE OR REPLACE FUNCTION public.guard_profile_role_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_is_super boolean;
  v_caller_role text;
  remaining_super_admins integer;
BEGIN
  -- Allow privileged SQL Editor / service-role maintenance where auth.uid() is null
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  v_caller_is_super := public.is_super_admin();
  v_caller_role := public.current_user_role();

  -- Non-admins can never change role or active status
  IF NOT v_caller_is_super AND v_caller_role IS DISTINCT FROM 'admin' THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.active IS DISTINCT FROM OLD.active THEN
      RAISE EXCEPTION 'Only an active Admin or Owner can change user role or activation status';
    END IF;
    RETURN NEW;
  END IF;

  -- Regular Factory Admin restrictions (cannot touch super_admin or other admins, cannot create admins)
  IF NOT v_caller_is_super THEN
    IF OLD.role = 'super_admin' OR NEW.role = 'super_admin' THEN
      RAISE EXCEPTION 'Protected account: Factory Admins cannot modify Owner (Super Admin) accounts';
    END IF;

    IF OLD.role = 'admin' AND (NEW.role IS DISTINCT FROM OLD.role OR NEW.active IS DISTINCT FROM OLD.active) THEN
      RAISE EXCEPTION 'Only the Owner (Super Admin) can modify, demote, or suspend Admin accounts';
    END IF;

    IF NEW.role = 'admin' AND OLD.role IS DISTINCT FROM 'admin' THEN
      RAISE EXCEPTION 'Only the Owner (Super Admin) can promote users to Admin';
    END IF;
  END IF;

  -- Never allow removing or deactivating the last remaining active super_admin
  IF OLD.role = 'super_admin' AND OLD.active = true AND (NEW.role <> 'super_admin' OR NEW.active = false) THEN
    SELECT COUNT(*) INTO remaining_super_admins
      FROM public.profiles
     WHERE role = 'super_admin'
       AND active = true
       AND user_id <> OLD.user_id;
    IF remaining_super_admins = 0 THEN
      RAISE EXCEPTION 'Cannot demote or deactivate the last active Owner (Super Admin) account';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_role_changes ON public.profiles;
CREATE TRIGGER trg_guard_profile_role_changes
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role_changes();

-- Prevent regular Factory Admins from deleting super_admin or other admin profiles
CREATE OR REPLACE FUNCTION public.guard_profile_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  remaining_super_admins integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN OLD;
  END IF;

  IF NOT public.is_super_admin() THEN
    IF OLD.role IN ('super_admin', 'admin') THEN
      RAISE EXCEPTION 'Only the Owner (Super Admin) can remove Admin or Owner accounts';
    END IF;
  END IF;

  IF OLD.role = 'super_admin' AND OLD.active = true THEN
    SELECT COUNT(*) INTO remaining_super_admins
      FROM public.profiles
     WHERE role = 'super_admin'
       AND active = true
       AND user_id <> OLD.user_id;
    IF remaining_super_admins = 0 THEN
      RAISE EXCEPTION 'Cannot delete the last active Owner (Super Admin) account';
    END IF;
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_delete ON public.profiles;
CREATE TRIGGER trg_guard_profile_delete
  BEFORE DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_delete();

-- 5. Lock factory_active / suspended_reason strictly to super_admin
CREATE OR REPLACE FUNCTION public.guard_factory_license_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT public.is_super_admin() THEN
      NEW.factory_active := true;
      NEW.suspended_reason := '';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.factory_active IS DISTINCT FROM OLD.factory_active
      OR NEW.suspended_reason IS DISTINCT FROM OLD.suspended_reason)
     AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only the Owner (Super Admin) can pause or resume factory access';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_factory_license_changes ON public.factory_settings;
CREATE TRIGGER trg_guard_factory_license_changes
  BEFORE INSERT OR UPDATE ON public.factory_settings
  FOR EACH ROW EXECUTE FUNCTION public.guard_factory_license_changes();

-- 6. Tighten RLS policies on profiles, user_lines, and factory_settings
DROP POLICY IF EXISTS "profiles_read_own_or_admin" ON public.profiles;
DROP POLICY IF EXISTS "profiles_admin_write" ON public.profiles;

CREATE POLICY "profiles_read_own_or_admin" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_super_admin()
    OR (public.current_user_role() = 'admin' AND role <> 'super_admin')
  );

CREATE POLICY "profiles_admin_write" ON public.profiles
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (public.current_user_role() = 'admin' AND role IN ('planner', 'ie', 'supervisor', 'qc', 'viewer'))
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.current_user_role() = 'admin' AND role IN ('planner', 'ie', 'supervisor', 'qc', 'viewer'))
  );

DROP POLICY IF EXISTS "user_lines_read" ON public.user_lines;
DROP POLICY IF EXISTS "user_lines_admin" ON public.user_lines;

CREATE POLICY "user_lines_read" ON public.user_lines
  FOR SELECT TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_user())
    OR public.is_super_admin()
    OR (
      public.current_user_role() = 'admin'
      AND NOT EXISTS (
        SELECT 1 FROM public.profiles p
         WHERE p.user_id = user_lines.user_id
           AND p.role = 'super_admin'
      )
    )
  );

CREATE POLICY "user_lines_admin" ON public.user_lines
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.current_user_role() = 'admin'
      AND NOT EXISTS (
        SELECT 1 FROM public.profiles p
         WHERE p.user_id = user_lines.user_id
           AND p.role IN ('super_admin', 'admin')
      )
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      public.current_user_role() = 'admin'
      AND NOT EXISTS (
        SELECT 1 FROM public.profiles p
         WHERE p.user_id = user_lines.user_id
           AND p.role IN ('super_admin', 'admin')
      )
    )
  );

DROP POLICY IF EXISTS factory_settings_select ON public.factory_settings;
CREATE POLICY factory_settings_select
  ON public.factory_settings FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS factory_settings_admin_write ON public.factory_settings;
CREATE POLICY factory_settings_admin_write
  ON public.factory_settings FOR ALL
  TO authenticated
  USING (public.is_super_admin() OR public.current_user_role() = 'admin')
  WITH CHECK (public.is_super_admin() OR public.current_user_role() = 'admin');

-- 7. Promote primary Owner account to super_admin (safe & idempotent)
UPDATE public.profiles
   SET role = 'super_admin',
       active = true,
       updated_at = now()
 WHERE lower(email) = 'talukdermaqaiyum@gmail.com';
