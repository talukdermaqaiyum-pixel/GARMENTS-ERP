-- =============================================================================
-- Garments MES Migration 007 (Phase 1): Security & Strict Role-Based RLS Hardening
-- Safe, idempotent, non-destructive migration (does NOT delete any data).
-- Enforces RBAC, active-account gating, and line-level isolation inside PostgreSQL.
-- =============================================================================

-- 1. Harden SECURITY DEFINER RLS helper functions
create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and exists (
       select 1
         from public.profiles
        where user_id = auth.uid()
          and active = true
     );
$$;

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role
    from public.profiles
   where user_id = auth.uid()
     and active = true
   limit 1;
$$;

-- Fix: inactive users must NEVER pass has_line_access() even if stale user_lines rows exist
create or replace function public.has_line_access(target_line uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not public.is_active_user() then false
    when public.current_user_role() in ('admin', 'planner', 'ie', 'viewer') then true
    else exists (
      select 1
        from public.user_lines
       where user_id = auth.uid()
         and line_id = target_line
    )
  end;
$$;

-- Defense-in-depth trigger: prevent authenticated self-escalation and accidental last-admin lockout
create or replace function public.guard_profile_role_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  remaining_admins integer;
begin
  -- Allow privileged SQL Editor / service-role maintenance where auth.uid() is null
  if auth.uid() is null then
    return new;
  end if;

  if public.current_user_role() is distinct from 'admin' then
    if new.role is distinct from old.role or new.active is distinct from old.active then
      raise exception 'Only an active admin can change user role or activation status';
    end if;
  end if;

  -- Prevent removing or deactivating the last remaining active admin
  if old.role = 'admin' and old.active = true and (new.role <> 'admin' or new.active = false) then
    select count(*) into remaining_admins
      from public.profiles
     where role = 'admin'
       and active = true
       and user_id <> old.user_id;
    if remaining_admins = 0 then
      raise exception 'Cannot demote or deactivate the last active admin account';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_profile_role_changes on public.profiles;
create trigger trg_guard_profile_role_changes
  before update on public.profiles
  for each row execute function public.guard_profile_role_changes();

-- 2. Revoke unauthenticated (anon) privileges & lock down audit_logs + RPC execution
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

revoke insert, update, delete on public.audit_logs from anon, authenticated;

revoke execute on function public.is_active_user() from public, anon;
grant execute on function public.is_active_user() to authenticated;

revoke execute on function public.current_user_role() from public, anon;
grant execute on function public.current_user_role() to authenticated;

revoke execute on function public.has_line_access(uuid) from public, anon;
grant execute on function public.has_line_access(uuid) to authenticated;

do $$
begin
  if to_regprocedure('public.upsert_offline_production_log(uuid,uuid,uuid,date,text,integer,integer,integer,integer,uuid,text,integer)') is not null then
    revoke execute on function public.upsert_offline_production_log(uuid,uuid,uuid,date,text,integer,integer,integer,integer,uuid,text,integer) from public, anon;
    grant execute on function public.upsert_offline_production_log(uuid,uuid,uuid,date,text,integer,integer,integer,integer,uuid,text,integer) to authenticated;
  end if;
end $$;

-- 3. Ensure RLS is enabled on every core table
alter table public.units_floors enable row level security;
alter table public.sewing_lines enable row level security;
alter table public.shifts enable row level security;
alter table public.holidays enable row level security;
alter table public.profiles enable row level security;
alter table public.user_lines enable row level security;
alter table public.defect_types enable row level security;
alter table public.npt_reasons enable row level security;
alter table public.device_tokens enable row level security;
alter table public.orders_styles enable row level security;
alter table public.ie_style_standards enable row level security;
alter table public.ob_operations enable row level security;
alter table public.line_loading_plans enable row level security;
alter table public.hourly_production enable row level security;
alter table public.qc_inspections enable row level security;
alter table public.qc_defects enable row level security;
alter table public.audit_logs enable row level security;

-- 4. Master Data tables: active authenticated users read; admin only writes
drop policy if exists "masters_read_floors" on public.units_floors;
drop policy if exists "masters_admin_floors" on public.units_floors;
create policy "masters_read_floors" on public.units_floors
  for select to authenticated
  using (public.is_active_user());
create policy "masters_admin_floors" on public.units_floors
  for all to authenticated
  using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

drop policy if exists "masters_read_lines" on public.sewing_lines;
drop policy if exists "masters_admin_lines" on public.sewing_lines;
create policy "masters_read_lines" on public.sewing_lines
  for select to authenticated
  using (public.is_active_user());
create policy "masters_admin_lines" on public.sewing_lines
  for all to authenticated
  using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

drop policy if exists "masters_read_shifts" on public.shifts;
drop policy if exists "masters_admin_shifts" on public.shifts;
create policy "masters_read_shifts" on public.shifts
  for select to authenticated
  using (public.is_active_user());
create policy "masters_admin_shifts" on public.shifts
  for all to authenticated
  using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

drop policy if exists "masters_read_holidays" on public.holidays;
drop policy if exists "masters_admin_holidays" on public.holidays;
create policy "masters_read_holidays" on public.holidays
  for select to authenticated
  using (public.is_active_user());
create policy "masters_admin_holidays" on public.holidays
  for all to authenticated
  using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

drop policy if exists "masters_read_defects" on public.defect_types;
drop policy if exists "masters_admin_defects" on public.defect_types;
create policy "masters_read_defects" on public.defect_types
  for select to authenticated
  using (public.is_active_user());
create policy "masters_admin_defects" on public.defect_types
  for all to authenticated
  using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

drop policy if exists "masters_read_npt" on public.npt_reasons;
drop policy if exists "masters_admin_npt" on public.npt_reasons;
create policy "masters_read_npt" on public.npt_reasons
  for select to authenticated
  using (public.is_active_user());
create policy "masters_admin_npt" on public.npt_reasons
  for all to authenticated
  using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

-- 5. Profiles, User-Line assignments, and Device Tokens
drop policy if exists "profiles_read_own_or_admin" on public.profiles;
drop policy if exists "profiles_admin_write" on public.profiles;
create policy "profiles_read_own_or_admin" on public.profiles
  for select to authenticated
  using (user_id = auth.uid() or public.current_user_role() = 'admin');
create policy "profiles_admin_write" on public.profiles
  for all to authenticated
  using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

drop policy if exists "user_lines_read" on public.user_lines;
drop policy if exists "user_lines_admin" on public.user_lines;
create policy "user_lines_read" on public.user_lines
  for select to authenticated
  using ((user_id = auth.uid() and public.is_active_user()) or public.current_user_role() = 'admin');
create policy "user_lines_admin" on public.user_lines
  for all to authenticated
  using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

drop policy if exists "device_tokens_own" on public.device_tokens;
create policy "device_tokens_own" on public.device_tokens
  for all to authenticated
  using (public.is_active_user() and user_id = auth.uid())
  with check (public.is_active_user() and user_id = auth.uid());

-- 6. Orders & Line Loading Plans: admin & planner write; active users read (line-scoped for plans)
drop policy if exists "orders_read" on public.orders_styles;
drop policy if exists "orders_write" on public.orders_styles;
drop policy if exists "orders_update" on public.orders_styles;
drop policy if exists "orders_delete" on public.orders_styles;
create policy "orders_read" on public.orders_styles
  for select to authenticated
  using (public.is_active_user());
create policy "orders_write" on public.orders_styles
  for insert to authenticated
  with check (public.current_user_role() in ('admin', 'planner'));
create policy "orders_update" on public.orders_styles
  for update to authenticated
  using (public.current_user_role() in ('admin', 'planner'))
  with check (public.current_user_role() in ('admin', 'planner'));
create policy "orders_delete" on public.orders_styles
  for delete to authenticated
  using (public.current_user_role() in ('admin', 'planner'));

drop policy if exists "plans_read" on public.line_loading_plans;
drop policy if exists "plans_write" on public.line_loading_plans;
drop policy if exists "plans_update" on public.line_loading_plans;
drop policy if exists "plans_delete" on public.line_loading_plans;
create policy "plans_read" on public.line_loading_plans
  for select to authenticated
  using (public.is_active_user() and public.has_line_access(line_id));
create policy "plans_write" on public.line_loading_plans
  for insert to authenticated
  with check (public.current_user_role() in ('admin', 'planner'));
create policy "plans_update" on public.line_loading_plans
  for update to authenticated
  using (public.current_user_role() in ('admin', 'planner'))
  with check (public.current_user_role() in ('admin', 'planner'));
create policy "plans_delete" on public.line_loading_plans
  for delete to authenticated
  using (public.current_user_role() in ('admin', 'planner'));

-- 7. IE Standards & Operation Breakdown: admin & ie manage/approve; planner may only insert initial DRAFT shell
drop policy if exists "ie_std_read" on public.ie_style_standards;
drop policy if exists "ie_std_write" on public.ie_style_standards;
drop policy if exists "ie_std_insert" on public.ie_style_standards;
drop policy if exists "ie_std_update" on public.ie_style_standards;
drop policy if exists "ie_std_delete" on public.ie_style_standards;
create policy "ie_std_read" on public.ie_style_standards
  for select to authenticated
  using (public.is_active_user());
create policy "ie_std_insert" on public.ie_style_standards
  for insert to authenticated
  with check (
    public.current_user_role() in ('admin', 'ie')
    or (public.current_user_role() = 'planner' and status = 'DRAFT')
  );
create policy "ie_std_update" on public.ie_style_standards
  for update to authenticated
  using (public.current_user_role() in ('admin', 'ie'))
  with check (public.current_user_role() in ('admin', 'ie'));
create policy "ie_std_delete" on public.ie_style_standards
  for delete to authenticated
  using (public.current_user_role() in ('admin', 'ie'));

drop policy if exists "ob_ops_read" on public.ob_operations;
drop policy if exists "ob_ops_write" on public.ob_operations;
create policy "ob_ops_read" on public.ob_operations
  for select to authenticated
  using (public.is_active_user());
create policy "ob_ops_write" on public.ob_operations
  for all to authenticated
  using (public.current_user_role() in ('admin', 'ie'))
  with check (public.current_user_role() in ('admin', 'ie'));

-- 8. Hourly Production: line-scoped reads & writes (explicit WITH CHECK blocks line-hopping)
drop policy if exists "prod_read" on public.hourly_production;
drop policy if exists "prod_write" on public.hourly_production;
drop policy if exists "prod_update" on public.hourly_production;
drop policy if exists "prod_delete" on public.hourly_production;
create policy "prod_read" on public.hourly_production
  for select to authenticated
  using (public.is_active_user() and public.has_line_access(line_id));
create policy "prod_write" on public.hourly_production
  for insert to authenticated
  with check (
    public.current_user_role() = 'admin'
    or (public.current_user_role() = 'supervisor' and public.has_line_access(line_id))
  );
create policy "prod_update" on public.hourly_production
  for update to authenticated
  using (
    public.current_user_role() = 'admin'
    or (public.current_user_role() = 'supervisor' and public.has_line_access(line_id))
  )
  with check (
    public.current_user_role() = 'admin'
    or (public.current_user_role() = 'supervisor' and public.has_line_access(line_id))
  );
create policy "prod_delete" on public.hourly_production
  for delete to authenticated
  using (
    public.current_user_role() = 'admin'
    or (public.current_user_role() = 'supervisor' and public.has_line_access(line_id))
  );

-- 9. Quality Inspections & Defects: line-scoped reads & writes (blocks cross-line defect access/mutation)
drop policy if exists "qc_read" on public.qc_inspections;
drop policy if exists "qc_write" on public.qc_inspections;
drop policy if exists "qc_update" on public.qc_inspections;
drop policy if exists "qc_delete" on public.qc_inspections;
create policy "qc_read" on public.qc_inspections
  for select to authenticated
  using (public.is_active_user() and public.has_line_access(line_id));
create policy "qc_write" on public.qc_inspections
  for insert to authenticated
  with check (
    public.current_user_role() = 'admin'
    or (public.current_user_role() = 'qc' and public.has_line_access(line_id))
  );
create policy "qc_update" on public.qc_inspections
  for update to authenticated
  using (
    public.current_user_role() = 'admin'
    or (public.current_user_role() = 'qc' and public.has_line_access(line_id))
  )
  with check (
    public.current_user_role() = 'admin'
    or (public.current_user_role() = 'qc' and public.has_line_access(line_id))
  );
create policy "qc_delete" on public.qc_inspections
  for delete to authenticated
  using (
    public.current_user_role() = 'admin'
    or (public.current_user_role() = 'qc' and public.has_line_access(line_id))
  );

drop policy if exists "qc_defects_read" on public.qc_defects;
drop policy if exists "qc_defects_write" on public.qc_defects;
create policy "qc_defects_read" on public.qc_defects
  for select to authenticated
  using (
    public.is_active_user()
    and exists (
      select 1
        from public.qc_inspections qi
       where qi.id = inspection_id
         and public.has_line_access(qi.line_id)
    )
  );
create policy "qc_defects_write" on public.qc_defects
  for all to authenticated
  using (
    public.current_user_role() = 'admin'
    or (
      public.current_user_role() = 'qc'
      and exists (
        select 1
          from public.qc_inspections qi
         where qi.id = inspection_id
           and public.has_line_access(qi.line_id)
      )
    )
  )
  with check (
    public.current_user_role() = 'admin'
    or (
      public.current_user_role() = 'qc'
      and exists (
        select 1
          from public.qc_inspections qi
         where qi.id = inspection_id
           and public.has_line_access(qi.line_id)
      )
    )
  );

-- 10. Audit Logs: strictly admin read-only (inserts happen only via SECURITY DEFINER triggers)
drop policy if exists "audit_admin_read_only" on public.audit_logs;
create policy "audit_admin_read_only" on public.audit_logs
  for select to authenticated
  using (public.current_user_role() = 'admin');

-- 11. Harden optional additive tables from migrations 002, 005, and 006 if present
do $$
begin
  if to_regclass('public.ta_milestones') is not null then
    execute 'alter table public.ta_milestones enable row level security';
    execute 'drop policy if exists "ta_read" on public.ta_milestones';
    execute 'drop policy if exists "ta_write" on public.ta_milestones';
    execute 'create policy "ta_read" on public.ta_milestones for select to authenticated using (public.is_active_user())';
    execute 'create policy "ta_write" on public.ta_milestones for all to authenticated using (public.current_user_role() in (''admin'',''planner'')) with check (public.current_user_role() in (''admin'',''planner''))';
  end if;

  if to_regclass('public.risk_analysis_items') is not null then
    execute 'alter table public.risk_analysis_items enable row level security';
    execute 'drop policy if exists "risk_read" on public.risk_analysis_items';
    execute 'drop policy if exists "risk_write" on public.risk_analysis_items';
    execute 'create policy "risk_read" on public.risk_analysis_items for select to authenticated using (public.is_active_user() and public.has_line_access(line_id))';
    execute 'create policy "risk_write" on public.risk_analysis_items for all to authenticated using (public.current_user_role() in (''admin'',''planner'')) with check (public.current_user_role() in (''admin'',''planner''))';
  end if;

  if to_regclass('public.sample_plan_items') is not null then
    execute 'alter table public.sample_plan_items enable row level security';
    execute 'drop policy if exists "sample_read" on public.sample_plan_items';
    execute 'drop policy if exists "sample_write" on public.sample_plan_items';
    execute 'create policy "sample_read" on public.sample_plan_items for select to authenticated using (public.is_active_user())';
    execute 'create policy "sample_write" on public.sample_plan_items for all to authenticated using (public.current_user_role() in (''admin'',''planner'')) with check (public.current_user_role() in (''admin'',''planner''))';
  end if;

  if to_regclass('public.po_color_sizes') is not null then
    execute 'alter table public.po_color_sizes enable row level security';
    execute 'drop policy if exists "po_cs_read" on public.po_color_sizes';
    execute 'drop policy if exists "po_cs_write" on public.po_color_sizes';
    execute 'create policy "po_cs_read" on public.po_color_sizes for select to authenticated using (public.is_active_user())';
    execute 'create policy "po_cs_write" on public.po_color_sizes for all to authenticated using (public.current_user_role() in (''admin'',''planner'')) with check (public.current_user_role() in (''admin'',''planner''))';
  end if;

  if to_regclass('public.wip_stage_logs') is not null then
    execute 'alter table public.wip_stage_logs enable row level security';
    execute 'drop policy if exists "wip_logs_read" on public.wip_stage_logs';
    execute 'drop policy if exists "wip_logs_write" on public.wip_stage_logs';
    execute 'drop policy if exists "wip_logs_insert" on public.wip_stage_logs';
    execute 'drop policy if exists "wip_logs_update" on public.wip_stage_logs';
    execute 'drop policy if exists "wip_logs_delete" on public.wip_stage_logs';
    execute 'create policy "wip_logs_read" on public.wip_stage_logs for select to authenticated using (public.is_active_user())';
    execute 'create policy "wip_logs_insert" on public.wip_stage_logs for insert to authenticated with check (public.current_user_role() in (''admin'',''planner'',''supervisor''))';
    execute 'create policy "wip_logs_update" on public.wip_stage_logs for update to authenticated using (public.current_user_role() in (''admin'',''planner'',''supervisor'')) with check (public.current_user_role() in (''admin'',''planner'',''supervisor''))';
    execute 'create policy "wip_logs_delete" on public.wip_stage_logs for delete to authenticated using (public.current_user_role() in (''admin'',''planner''))';
  end if;

  if to_regclass('public.machine_pool') is not null then
    execute 'alter table public.machine_pool enable row level security';
    execute 'drop policy if exists "machine_pool_read" on public.machine_pool';
    execute 'drop policy if exists "machine_pool_write" on public.machine_pool';
    execute 'create policy "machine_pool_read" on public.machine_pool for select to authenticated using (public.is_active_user())';
    execute 'create policy "machine_pool_write" on public.machine_pool for all to authenticated using (public.current_user_role() in (''admin'',''planner'',''ie'')) with check (public.current_user_role() in (''admin'',''planner'',''ie''))';
  end if;
end $$;
