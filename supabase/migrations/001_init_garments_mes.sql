-- Garments Planning & IE Mini-ERP (TRD v1.1)
-- Complete PostgreSQL Schema, RLS Policies, Approved-SMV Gate, Immutable Audit Triggers & Offline Sync RPCs

create extension if not exists "pgcrypto";

-- =============================================================================
-- 1. MASTER & AUTH TABLES
-- =============================================================================

create table if not exists public.units_floors (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sewing_lines (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  floor_id uuid not null references public.units_floors(id) on delete restrict,
  machines integer not null check (machines > 0),
  std_operators integer not null check (std_operators >= 0),
  std_helpers integer not null check (std_helpers >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  start_time time not null,
  end_time time not null,
  break_min integer not null default 60 check (break_min >= 0),
  net_hours numeric(5,2) not null check (net_hours > 0 and net_hours <= 24),
  crosses_midnight boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.holidays (
  id uuid primary key default gen_random_uuid(),
  date date not null unique,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  role text not null default 'viewer' check (role in ('admin','planner','ie','supervisor','qc','viewer')),
  active boolean not null default false, -- Pending admin approval until activated (PRD A0)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_lines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  line_id uuid not null references public.sewing_lines(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, line_id)
);

create table if not exists public.defect_types (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.npt_reasons (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  fcm_token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- =============================================================================
-- 2. PLANNING & IE TABLES
-- =============================================================================

create table if not exists public.orders_styles (
  id uuid primary key default gen_random_uuid(),
  buyer text not null,
  style_id text not null,
  po_no text not null,
  item_category text not null default 'Shirt',
  commodity text not null default 'WOVEN' check (commodity in ('WOVEN','KNIT')),
  qty integer not null check (qty > 0),
  ex_factory date not null,
  gsm numeric(8,2) not null default 0,
  dia numeric(8,2) not null default 0, -- width/marker planning only; excluded from weight formula
  loss_pct numeric(5,2) not null default 0,
  body_area_m2 numeric(6,3) not null default 0.850,
  status text not null default 'Open' check (status in ('Open','In Planning','Planned','Running','Completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(po_no, style_id)
);

create table if not exists public.ie_style_standards (
  id uuid primary key default gen_random_uuid(),
  order_style_id uuid not null references public.orders_styles(id) on delete restrict,
  version integer not null default 1 check (version > 0),
  smv numeric(8,4) not null check (smv > 0),
  target_eff numeric(5,2) not null default 70.00 check (target_eff > 0 and target_eff <= 100),
  learning_curve integer[] not null default array[40,60,80,100],
  cot_min integer not null default 120 check (cot_min >= 0),
  status text not null default 'DRAFT' check (status in ('DRAFT','APPROVED')),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(order_style_id, version)
);

create table if not exists public.ob_operations (
  id uuid primary key default gen_random_uuid(),
  standard_id uuid not null references public.ie_style_standards(id) on delete cascade,
  seq integer not null check (seq > 0),
  name text not null,
  machine text not null default 'SNLS',
  smv numeric(8,4) not null check (smv > 0),
  workers integer not null check (workers > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.line_loading_plans (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references public.sewing_lines(id) on delete restrict,
  order_style_id uuid not null references public.orders_styles(id) on delete restrict,
  standard_id uuid not null references public.ie_style_standards(id) on delete restrict,
  shift_id uuid not null references public.shifts(id) on delete restrict,
  start_date date not null,
  qty integer not null check (qty > 0),
  projected_end date not null,
  utilization_pct numeric(6,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- =============================================================================
-- 3. FLOOR EXECUTION & QUALITY TABLES
-- =============================================================================

create table if not exists public.hourly_production (
  id uuid primary key default gen_random_uuid(),
  client_sync_id uuid not null unique,
  line_id uuid not null references public.sewing_lines(id) on delete restrict,
  order_style_id uuid not null references public.orders_styles(id) on delete restrict,
  date date not null,
  hour_slot text not null,
  good_qty integer not null check (good_qty >= 0),
  operators integer not null check (operators >= 0),
  helpers integer not null check (helpers >= 0),
  npt_min integer not null default 0 check (npt_min >= 0), -- man-minutes
  npt_reason_id uuid references public.npt_reasons(id),
  remarks text not null default '',
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(line_id, order_style_id, date, hour_slot)
);

create table if not exists public.qc_inspections (
  id uuid primary key default gen_random_uuid(),
  client_sync_id uuid not null unique,
  line_id uuid not null references public.sewing_lines(id) on delete restrict,
  order_style_id uuid not null references public.orders_styles(id) on delete restrict,
  date date not null,
  hour_slot text not null,
  checked integer not null check (checked >= 0),
  pass_qty integer not null check (pass_qty >= 0),
  alter_qty integer not null check (alter_qty >= 0),
  reject_qty integer not null check (reject_qty >= 0),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (pass_qty + alter_qty + reject_qty = checked),
  unique(line_id, order_style_id, date, hour_slot)
);

create table if not exists public.qc_defects (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.qc_inspections(id) on delete cascade,
  defect_type_id uuid not null references public.defect_types(id) on delete restrict,
  qty integer not null check (qty > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- =============================================================================
-- 4. APPEND-ONLY IMMUTABLE AUDIT LOG (TRD Sec 7)
-- =============================================================================

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  table_name text not null,
  record_id uuid not null,
  action text not null,
  old_value jsonb,
  new_value jsonb,
  changed_by uuid references auth.users(id),
  occurred_at timestamptz not null default now()
);

-- Strictly prevent UPDATE, DELETE, TRUNCATE on audit_logs
revoke update, delete, truncate on public.audit_logs from public, anon, authenticated;

create or replace function public.prevent_audit_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'audit_logs is append-only; % is prohibited', tg_op;
end;
$$;

drop trigger if exists trg_audit_immutable on public.audit_logs;
create trigger trg_audit_immutable
  before update or delete on public.audit_logs
  for each row execute function public.prevent_audit_mutation();

-- =============================================================================
-- 5. SECURITY DEFINER HELPER FUNCTIONS FOR RLS
-- =============================================================================

create or replace function public.current_user_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.profiles where user_id = auth.uid() and active = true limit 1;
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where user_id = auth.uid() and active = true);
$$;

create or replace function public.has_line_access(target_line uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when public.current_user_role() in ('admin','planner','ie','viewer') then true
    else exists(
      select 1 from public.user_lines
      where user_id = auth.uid() and line_id = target_line
    )
  end;
$$;

-- New sign-in automatically creates inactive viewer profile (cannot self-promote!)
create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, email, full_name, role, active)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    'viewer',
    false
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Enforce Approved-SMV gate in PostgreSQL (not just UI!)
create or replace function public.enforce_approved_smv_on_plan()
returns trigger language plpgsql as $$
declare
  std_status text;
begin
  select status into std_status from public.ie_style_standards where id = new.standard_id;
  if std_status is distinct from 'APPROVED' then
    raise exception 'Cannot allocate style to line: IE SMV standard must be APPROVED first';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_approved_smv on public.line_loading_plans;
create trigger trg_enforce_approved_smv
  before insert or update on public.line_loading_plans
  for each row execute function public.enforce_approved_smv_on_plan();

-- Generic audit trigger
create or replace function public.log_audit_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  rec_id uuid;
begin
  rec_id := coalesce((case when tg_op = 'DELETE' then old.id else new.id end), gen_random_uuid());
  insert into public.audit_logs (table_name, record_id, action, old_value, new_value, changed_by)
  values (
    tg_table_name,
    rec_id,
    tg_op,
    case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) else null end,
    case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) else null end,
    auth.uid()
  );
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- Attach audit triggers to all required TRD Sec 7 tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'orders_styles','ie_style_standards','line_loading_plans',
    'hourly_production','qc_inspections','profiles','user_lines'
  ] loop
    execute format('drop trigger if exists trg_audit_%I on public.%I', tbl, tbl);
    execute format(
      'create trigger trg_audit_%I after insert or update or delete on public.%I for each row execute function public.log_audit_event()',
      tbl, tbl
    );
  end loop;
end $$;

-- =============================================================================
-- 6. ROW LEVEL SECURITY (RLS) ON EVERY TABLE (TRD Sec 5 Matrix)
-- =============================================================================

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

-- Masters: active users can read; admin writes
create policy "masters_read_floors" on public.units_floors for select using (public.is_active_user());
create policy "masters_admin_floors" on public.units_floors for all using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

create policy "masters_read_lines" on public.sewing_lines for select using (public.is_active_user());
create policy "masters_admin_lines" on public.sewing_lines for all using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

create policy "masters_read_shifts" on public.shifts for select using (public.is_active_user());
create policy "masters_admin_shifts" on public.shifts for all using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

create policy "masters_read_holidays" on public.holidays for select using (public.is_active_user());
create policy "masters_admin_holidays" on public.holidays for all using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

create policy "masters_read_defects" on public.defect_types for select using (public.is_active_user());
create policy "masters_admin_defects" on public.defect_types for all using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

create policy "masters_read_npt" on public.npt_reasons for select using (public.is_active_user());
create policy "masters_admin_npt" on public.npt_reasons for all using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

-- Profiles: users read own; admin manages all
create policy "profiles_read_own_or_admin" on public.profiles for select using (user_id = auth.uid() or public.current_user_role() = 'admin');
create policy "profiles_admin_write" on public.profiles for all using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

create policy "user_lines_read" on public.user_lines for select using (user_id = auth.uid() or public.current_user_role() = 'admin');
create policy "user_lines_admin" on public.user_lines for all using (public.current_user_role() = 'admin') with check (public.current_user_role() = 'admin');

create policy "device_tokens_own" on public.device_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Orders & Plans: admin, planner write; others read (supervisor/qc see own-line plans)
create policy "orders_read" on public.orders_styles for select using (public.is_active_user());
create policy "orders_write" on public.orders_styles for insert with check (public.current_user_role() in ('admin','planner'));
create policy "orders_update" on public.orders_styles for update using (public.current_user_role() in ('admin','planner')) with check (public.current_user_role() in ('admin','planner'));

create policy "plans_read" on public.line_loading_plans for select using (public.is_active_user() and public.has_line_access(line_id));
create policy "plans_write" on public.line_loading_plans for insert with check (public.current_user_role() in ('admin','planner'));
create policy "plans_update" on public.line_loading_plans for update using (public.current_user_role() in ('admin','planner')) with check (public.current_user_role() in ('admin','planner'));
create policy "plans_delete" on public.line_loading_plans for delete using (public.current_user_role() in ('admin','planner'));

-- IE Standards & OB: admin, ie write & approve; others read
create policy "ie_std_read" on public.ie_style_standards for select using (public.is_active_user());
create policy "ie_std_write" on public.ie_style_standards for all using (public.current_user_role() in ('admin','ie')) with check (public.current_user_role() in ('admin','ie'));

create policy "ob_ops_read" on public.ob_operations for select using (public.is_active_user());
create policy "ob_ops_write" on public.ob_operations for all using (public.current_user_role() in ('admin','ie')) with check (public.current_user_role() in ('admin','ie'));

-- Production: admin/planner/ie/viewer read all; supervisor/qc read own line; admin/supervisor write own line
create policy "prod_read" on public.hourly_production for select using (public.is_active_user() and public.has_line_access(line_id));
create policy "prod_write" on public.hourly_production for insert with check (public.current_user_role() = 'admin' or (public.current_user_role() = 'supervisor' and public.has_line_access(line_id)));
create policy "prod_update" on public.hourly_production for update using (public.current_user_role() = 'admin' or (public.current_user_role() = 'supervisor' and public.has_line_access(line_id)));

-- QC: admin/qc write own line
create policy "qc_read" on public.qc_inspections for select using (public.is_active_user() and public.has_line_access(line_id));
create policy "qc_write" on public.qc_inspections for insert with check (public.current_user_role() = 'admin' or (public.current_user_role() = 'qc' and public.has_line_access(line_id)));
create policy "qc_update" on public.qc_inspections for update using (public.current_user_role() = 'admin' or (public.current_user_role() = 'qc' and public.has_line_access(line_id)));

create policy "qc_defects_read" on public.qc_defects for select using (public.is_active_user());
create policy "qc_defects_write" on public.qc_defects for all using (public.current_user_role() in ('admin','qc')) with check (public.current_user_role() in ('admin','qc'));

-- Audit Logs: ADMIN READ ONLY (no insert/update/delete from clients)
create policy "audit_admin_read_only" on public.audit_logs for select using (public.current_user_role() = 'admin');

-- =============================================================================
-- 7. IDEMPOTENT OFFLINE SYNC RPCs (TRD Sec 6: INSERTED / DUPLICATE / CONFLICT)
-- =============================================================================

create or replace function public.upsert_offline_production_log(
  p_client_sync_id uuid,
  p_line_id uuid,
  p_order_style_id uuid,
  p_date date,
  p_hour_slot text,
  p_good_qty integer,
  p_operators integer,
  p_helpers integer,
  p_npt_min integer,
  p_npt_reason_id uuid,
  p_remarks text,
  p_base_version integer
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  existing_row public.hourly_production;
  role_name text;
begin
  role_name := public.current_user_role();
  if role_name not in ('admin','supervisor') or not public.has_line_access(p_line_id) then
    raise exception 'Unauthorized for line production entry';
  end if;

  select * into existing_row from public.hourly_production where client_sync_id = p_client_sync_id;
  if found then
    if existing_row.good_qty = p_good_qty and existing_row.operators = p_operators and existing_row.helpers = p_helpers and existing_row.npt_min = p_npt_min then
      return jsonb_build_object('status', 'DUPLICATE', 'version', existing_row.version, 'id', existing_row.id);
    end if;
    return jsonb_build_object('status', 'CONFLICT', 'server_row', to_jsonb(existing_row));
  end if;

  select * into existing_row from public.hourly_production
    where line_id = p_line_id and order_style_id = p_order_style_id and date = p_date and hour_slot = p_hour_slot;
  if found then
    if existing_row.version <> p_base_version then
      return jsonb_build_object('status', 'CONFLICT', 'server_row', to_jsonb(existing_row));
    end if;
    update public.hourly_production
       set good_qty = p_good_qty, operators = p_operators, helpers = p_helpers,
           npt_min = p_npt_min, npt_reason_id = p_npt_reason_id, remarks = coalesce(p_remarks,''),
           version = version + 1, updated_at = now()
     where id = existing_row.id
     returning * into existing_row;
    return jsonb_build_object('status', 'INSERTED', 'version', existing_row.version, 'id', existing_row.id);
  end if;

  insert into public.hourly_production (
    client_sync_id, line_id, order_style_id, date, hour_slot,
    good_qty, operators, helpers, npt_min, npt_reason_id, remarks, version
  ) values (
    p_client_sync_id, p_line_id, p_order_style_id, p_date, p_hour_slot,
    p_good_qty, p_operators, p_helpers, p_npt_min, p_npt_reason_id, coalesce(p_remarks,''), 1
  ) returning * into existing_row;

  return jsonb_build_object('status', 'INSERTED', 'version', existing_row.version, 'id', existing_row.id);
end;
$$;
