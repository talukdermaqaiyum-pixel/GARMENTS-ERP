-- Optional additive migration 005: End-to-End WIP Stage Logs & Color/Size PO Breakdown
-- Safe to run on top of 001..004. Note: SEWING stage output is auto-pulled from hourly_production.

create table if not exists public.po_color_sizes (
  id uuid primary key default gen_random_uuid(),
  order_style_id uuid not null references public.orders_styles(id) on delete cascade,
  color text not null,
  size text not null,
  qty integer not null check (qty > 0),
  created_at timestamptz not null default now(),
  unique (order_style_id, color, size)
);

create table if not exists public.wip_stage_logs (
  id uuid primary key default gen_random_uuid(),
  order_style_id uuid not null references public.orders_styles(id) on delete cascade,
  stage text not null check (stage in ('CUTTING', 'INPUT', 'FINISHING', 'PACKING', 'SHIPMENT')),
  color text not null default 'ALL',
  date date not null,
  qty integer not null check (qty >= 0),
  remarks text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_po_color_sizes_order on public.po_color_sizes(order_style_id);
create index if not exists idx_wip_stage_logs_order_stage on public.wip_stage_logs(order_style_id, stage, date);

alter table public.po_color_sizes enable row level security;
alter table public.wip_stage_logs enable row level security;

drop policy if exists "po_cs_read" on public.po_color_sizes;
create policy "po_cs_read" on public.po_color_sizes for select using (public.is_active_user());

drop policy if exists "po_cs_write" on public.po_color_sizes;
create policy "po_cs_write" on public.po_color_sizes for all
  using (public.current_user_role() in ('admin', 'planner'))
  with check (public.current_user_role() in ('admin', 'planner'));

drop policy if exists "wip_logs_read" on public.wip_stage_logs;
create policy "wip_logs_read" on public.wip_stage_logs for select using (public.is_active_user());

drop policy if exists "wip_logs_write" on public.wip_stage_logs;
create policy "wip_logs_write" on public.wip_stage_logs for all
  using (public.current_user_role() in ('admin', 'planner', 'supervisor'))
  with check (public.current_user_role() in ('admin', 'planner', 'supervisor'));
