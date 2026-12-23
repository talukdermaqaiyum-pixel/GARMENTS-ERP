-- Garments MES Migration 002: Production & Planning Department Standards + SOP Tables
-- Safe additive migration on top of 001_init_garments_mes.sql

-- 1. Extend existing tables for Critical Operations, Complexity, Repeat Style, and Line Feeding Time
alter table public.orders_styles
  add column if not exists complexity text not null default 'SEMI_CRITICAL'
    check (complexity in ('BASIC','SEMI_CRITICAL','CRITICAL')),
  add column if not exists colors text not null default 'Assorted';

alter table public.ob_operations
  add column if not exists is_critical boolean not null default false;

alter table public.line_loading_plans
  add column if not exists is_repeat_style boolean not null default false,
  add column if not exists changeover_type text not null default 'STANDARD'
    check (changeover_type in ('STANDARD','EASY_TO_CRITICAL')),
  add column if not exists feeding_time_min integer not null default 0 check (feeding_time_min >= 0),
  add column if not exists prev_balance_shifted boolean not null default false;

-- 2. Time & Action (T&A) Calendar Follow-up Plan
create table if not exists public.ta_milestones (
  id uuid primary key default gen_random_uuid(),
  order_style_id uuid not null references public.orders_styles(id) on delete cascade,
  seq integer not null default 1 check (seq > 0),
  activity text not null,
  dependencies text not null default '',
  offset_days integer not null default 0,
  calendar_date date not null,
  revised_date date,
  status text not null default 'PENDING' check (status in ('PENDING','IN_PROGRESS','DONE','DELAYED')),
  remarks text not null default '',
  responsible text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Weekly Planning Risk Analysis Meeting (Running / Next 1 / Next 2 readiness gates)
create table if not exists public.risk_analysis_items (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references public.sewing_lines(id) on delete cascade,
  slot_type text not null check (slot_type in ('RUNNING','NEXT_1','NEXT_2')),
  order_style_id uuid references public.orders_styles(id) on delete set null,
  bpcd date,
  pcd date,
  sew_start date,
  sew_complete date,
  ship_date date,
  pattern_status text not null default 'PENDING' check (pattern_status in ('OK','WATCH','RISK','PENDING')),
  sample_status text not null default 'PENDING' check (sample_status in ('OK','WATCH','RISK','PENDING')),
  fabrics_status text not null default 'PENDING' check (fabrics_status in ('OK','WATCH','RISK','PENDING')),
  accessories_status text not null default 'PENDING' check (accessories_status in ('OK','WATCH','RISK','PENDING')),
  machines_folders_status text not null default 'PENDING' check (machines_folders_status in ('OK','WATCH','RISK','PENDING')),
  special_ops_status text not null default 'PENDING' check (special_ops_status in ('OK','WATCH','RISK','PENDING')),
  emb_print_status text not null default 'PENDING' check (emb_print_status in ('OK','WATCH','RISK','PENDING')),
  remarks text not null default '',
  updated_at timestamptz not null default now(),
  unique(line_id, slot_type)
);

-- 4. Sample Room Plan (Development / Fit / PP / Size Set Samples vs Daily Capacity)
create table if not exists public.sample_plan_items (
  id uuid primary key default gen_random_uuid(),
  buyer text not null,
  style_id text not null,
  item text not null,
  sample_type text not null check (sample_type in ('DEVELOPMENT','FIT','PP','SIZE_SET')),
  plan_date date not null,
  qty integer not null check (qty > 0),
  status text not null default 'PLANNED' check (status in ('PLANNED','SEWING','SUBMITTED','APPROVED')),
  remarks text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Enable RLS & Policies (Active users read; admin/planner manage SOP tables)
alter table public.ta_milestones enable row level security;
alter table public.risk_analysis_items enable row level security;
alter table public.sample_plan_items enable row level security;

drop policy if exists "ta_read" on public.ta_milestones;
create policy "ta_read" on public.ta_milestones for select using (public.is_active_user());
drop policy if exists "ta_write" on public.ta_milestones;
create policy "ta_write" on public.ta_milestones for all
  using (public.current_user_role() in ('admin','planner'))
  with check (public.current_user_role() in ('admin','planner'));

drop policy if exists "risk_read" on public.risk_analysis_items;
create policy "risk_read" on public.risk_analysis_items for select using (public.is_active_user());
drop policy if exists "risk_write" on public.risk_analysis_items;
create policy "risk_write" on public.risk_analysis_items for all
  using (public.current_user_role() in ('admin','planner'))
  with check (public.current_user_role() in ('admin','planner'));

drop policy if exists "sample_read" on public.sample_plan_items;
create policy "sample_read" on public.sample_plan_items for select using (public.is_active_user());
drop policy if exists "sample_write" on public.sample_plan_items;
create policy "sample_write" on public.sample_plan_items for all
  using (public.current_user_role() in ('admin','planner'))
  with check (public.current_user_role() in ('admin','planner'));
