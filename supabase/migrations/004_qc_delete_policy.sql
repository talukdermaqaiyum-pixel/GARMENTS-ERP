-- Optional additive migration 004: Allow admin/qc to delete mistaken QC inspection rows
-- Safe to run on top of 001_init_garments_mes.sql, 002_planning_sops_and_standards.sql, and 003_prod_delete_policy.sql

drop policy if exists "qc_delete" on public.qc_inspections;
create policy "qc_delete" on public.qc_inspections for delete
  using (
    public.current_user_role() = 'admin'
    or (public.current_user_role() = 'qc' and public.has_line_access(line_id))
  );
