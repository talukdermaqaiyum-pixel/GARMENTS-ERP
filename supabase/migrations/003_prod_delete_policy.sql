-- Optional additive migration 003: Allow admin/supervisor to delete mistaken production rows
-- Safe to run on top of 001_init_garments_mes.sql and 002_planning_sops_and_standards.sql

drop policy if exists "prod_delete" on public.hourly_production;
create policy "prod_delete" on public.hourly_production for delete
  using (
    public.current_user_role() = 'admin'
    or (public.current_user_role() = 'supervisor' and public.has_line_access(line_id))
  );
