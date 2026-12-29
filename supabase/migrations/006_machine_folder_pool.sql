-- Optional additive migration 006: Sewing Machine & Folder/Attachment Pool
-- Safe to run on top of 001..005. Enables factory asset inventory & live shortage calculation against OB plans.

create table if not exists public.machine_pool (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  category text not null check (category in ('MACHINE', 'FOLDER')),
  machine_type text not null,
  total_qty integer not null check (total_qty >= 0),
  in_maintenance_qty integer not null default 0 check (in_maintenance_qty >= 0),
  allocated_manual_qty integer not null default 0 check (allocated_manual_qty >= 0),
  location text not null default 'Main Store / Floor',
  remarks text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_machine_pool_category on public.machine_pool(category);
create index if not exists idx_machine_pool_type on public.machine_pool(machine_type);

alter table public.machine_pool enable row level security;

drop policy if exists "machine_pool_read" on public.machine_pool;
create policy "machine_pool_read" on public.machine_pool for select using (public.is_active_user());

drop policy if exists "machine_pool_write" on public.machine_pool;
create policy "machine_pool_write" on public.machine_pool for all
  using (public.current_user_role() in ('admin', 'planner', 'ie'))
  with check (public.current_user_role() in ('admin', 'planner', 'ie'));
