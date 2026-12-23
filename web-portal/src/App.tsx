import { useCallback, useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { Layout } from './components/Layout';
import { SignInPage } from './pages/SignInPage';
import { DashboardPage } from './pages/DashboardPage';
import { LineLoadingPage } from './pages/LineLoadingPage';
import { IeStandardsPage } from './pages/IeStandardsPage';
import { ReportsPage } from './pages/ReportsPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { buildSeedDataset } from './data/seedData';
import type {
  AuditLog,
  ErpDataset,
  HourlyProduction,
  IeStyleStandard,
  LineLoadingPlan,
  ObOperation,
  OrderStyle,
  Profile,
  QcInspection,
  SewingLine,
  Shift,
  WebRoute,
} from './types/erp';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient';

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [route, setRoute] = useState<WebRoute>('dashboard');
  const [data, setData] = useState<ErpDataset>(() => buildSeedDataset());
  const [syncError, setSyncError] = useState<string | null>(null);

  const loadFromSupabase = useCallback(async (activeProfile: Profile) => {
    if (!isSupabaseConfigured || !supabase || !activeProfile.active) return;

    const [
      floorsRes,
      linesRes,
      shiftsRes,
      holidaysRes,
      ordersRes,
      standardsRes,
      opsRes,
      plansRes,
      prodRes,
      nptReasonsRes,
      qcRes,
      qcDefectsRes,
      defectTypesRes,
      auditRes,
    ] = await Promise.all([
      supabase.from('units_floors').select('id, name'),
      supabase.from('sewing_lines').select('id, code, floor_id, machines, std_operators, std_helpers, active').order('code'),
      supabase.from('shifts').select('id, name, start_time, end_time, break_min, net_hours, crosses_midnight, active'),
      supabase.from('holidays').select('id, date, name').order('date'),
      supabase.from('orders_styles').select('id, buyer, style_id, po_no, item_category, commodity, qty, ex_factory, gsm, dia, loss_pct, body_area_m2, status').order('ex_factory'),
      supabase.from('ie_style_standards').select('id, order_style_id, version, smv, target_eff, learning_curve, cot_min, status, approved_by, approved_at'),
      supabase.from('ob_operations').select('id, standard_id, seq, name, machine, smv, workers').order('seq'),
      supabase.from('line_loading_plans').select('id, line_id, order_style_id, standard_id, shift_id, start_date, qty, projected_end, utilization_pct'),
      supabase.from('hourly_production').select('id, client_sync_id, line_id, order_style_id, date, hour_slot, good_qty, operators, helpers, npt_min, npt_reason_id, remarks, version'),
      supabase.from('npt_reasons').select('id, name'),
      supabase.from('qc_inspections').select('id, client_sync_id, line_id, order_style_id, date, hour_slot, checked, pass_qty, alter_qty, reject_qty, version'),
      supabase.from('qc_defects').select('inspection_id, defect_type_id, qty'),
      supabase.from('defect_types').select('id, name'),
      activeProfile.role === 'admin'
        ? supabase.from('audit_logs').select('id, table_name, record_id, action, old_value, new_value, changed_by, occurred_at').order('occurred_at', { ascending: false }).limit(150)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (floorsRes.error) {
      setSyncError(floorsRes.error.message);
      return;
    }

    const nptReasonById = new Map((nptReasonsRes.data ?? []).map((r) => [r.id as string, r.name as string]));
    const defectTypeById = new Map((defectTypesRes.data ?? []).map((d) => [d.id as string, d.name as string]));

    const defectsByInspection = new Map<string, Record<string, number>>();
    for (const row of qcDefectsRes.data ?? []) {
      const inspId = row.inspection_id as string;
      const dName = defectTypeById.get(row.defect_type_id as string) ?? 'Defect';
      const current = defectsByInspection.get(inspId) ?? {};
      current[dName] = (current[dName] ?? 0) + Number(row.qty);
      defectsByInspection.set(inspId, current);
    }

    const production: HourlyProduction[] = (prodRes.data ?? []).map((p) => ({
      id: p.id,
      client_sync_id: p.client_sync_id,
      line_id: p.line_id,
      order_style_id: p.order_style_id,
      date: p.date,
      hour_slot: p.hour_slot,
      good_qty: Number(p.good_qty),
      operators: Number(p.operators),
      helpers: Number(p.helpers),
      npt_min: Number(p.npt_min),
      npt_reason_name: p.npt_reason_id ? nptReasonById.get(p.npt_reason_id) ?? null : null,
      remarks: p.remarks ?? '',
      version: Number(p.version),
    }));

    const qc: QcInspection[] = (qcRes.data ?? []).map((q) => ({
      id: q.id,
      client_sync_id: q.client_sync_id,
      line_id: q.line_id,
      order_style_id: q.order_style_id,
      date: q.date,
      hour_slot: q.hour_slot,
      checked: Number(q.checked),
      pass_qty: Number(q.pass_qty),
      alter_qty: Number(q.alter_qty),
      reject_qty: Number(q.reject_qty),
      defects: defectsByInspection.get(q.id) ?? {},
      version: Number(q.version),
    }));

    const auditLogs: AuditLog[] = (auditRes.data ?? []).map((a) => ({
      id: a.id,
      table_name: a.table_name,
      record_id: a.record_id,
      action: a.action,
      old_value: a.old_value,
      new_value: a.new_value,
      changed_by: a.changed_by ?? 'system',
      occurred_at: String(a.occurred_at).replace('T', ' ').slice(0, 19),
    }));

    setSyncError(null);
    setData({
      floors: floorsRes.data ?? [],
      lines: (linesRes.data ?? []) as SewingLine[],
      shifts: (shiftsRes.data ?? []).map((s) => ({ ...s, net_hours: Number(s.net_hours) })) as Shift[],
      holidays: holidaysRes.data ?? [],
      orders: (ordersRes.data ?? []).map((o) => ({
        ...o,
        gsm: Number(o.gsm),
        dia: Number(o.dia),
        loss_pct: Number(o.loss_pct),
        body_area_m2: Number(o.body_area_m2),
      })) as OrderStyle[],
      standards: (standardsRes.data ?? []).map((st) => ({
        ...st,
        smv: Number(st.smv),
        target_eff: Number(st.target_eff),
        cot_min: Number(st.cot_min),
      })) as IeStyleStandard[],
      operations: (opsRes.data ?? []).map((op) => ({
        ...op,
        smv: Number(op.smv),
        workers: Number(op.workers),
      })) as ObOperation[],
      plans: (plansRes.data ?? []).map((pl) => ({
        ...pl,
        utilization_pct: Number(pl.utilization_pct),
      })) as LineLoadingPlan[],
      production,
      qc,
      auditLogs,
    });
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;

    const restoreSession = async () => {
      const { data: sessionRes } = await supabase!.auth.getSession();
      const userId = sessionRes.session?.user?.id;
      if (!userId || !active) return;
      const { data: prof } = await supabase!
        .from('profiles')
        .select('user_id, email, full_name, role, active')
        .eq('user_id', userId)
        .single();
      if (prof && active) {
        setProfile(prof as Profile);
      }
    };

    restoreSession();
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session?.user) {
        setProfile(null);
        return;
      }
      supabase!
        .from('profiles')
        .select('user_id, email, full_name, role, active')
        .eq('user_id', session.user.id)
        .single()
        .then(({ data: prof }) => {
          if (prof && active) setProfile(prof as Profile);
        });
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (profile?.active && isSupabaseConfigured) {
      loadFromSupabase(profile);
    }
  }, [profile, loadFromSupabase]);

  const appendAudit = (
    prev: ErpDataset,
    table_name: string,
    record_id: string,
    action: string,
    old_value: Record<string, unknown> | null,
    new_value: Record<string, unknown> | null,
  ) => [
    {
      id: `aud-${Date.now()}`,
      table_name,
      record_id,
      action,
      old_value,
      new_value,
      changed_by: profile?.full_name ?? 'system',
      occurred_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
    },
    ...prev.auditLogs,
  ];

  const handleSignOut = async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    }
    setProfile(null);
    setRoute('dashboard');
  };

  if (!profile) {
    return <SignInPage onSignedIn={(p) => setProfile(p)} />;
  }

  if (!profile.active) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#162238] p-6">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-2xl">
          <Clock className="mx-auto mb-3 h-10 w-10 text-amber-500" />
          <h2 className="text-lg font-bold text-slate-900">Account Pending Approval</h2>
          <p className="mt-2 text-xs text-slate-600">
            <strong>{profile.email}</strong> has no active role or data access until an Admin activates it in Supabase.
          </p>
          <button
            onClick={handleSignOut}
            className="mt-6 min-h-[42px] w-full rounded-lg bg-[#087F8C] text-xs font-bold text-white"
          >
            Back to Sign In
          </button>
        </div>
      </div>
    );
  }

  const handleAddPlan = async (plan: LineLoadingPlan) => {
    if (isSupabaseConfigured && supabase) {
      const { id: _unusedId, ...payload } = plan;
      const { data: inserted, error } = await supabase
        .from('line_loading_plans')
        .insert(payload)
        .select('id, line_id, order_style_id, standard_id, shift_id, start_date, qty, projected_end, utilization_pct')
        .single();
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      if (inserted) return;
    }
    setData((prev) => ({
      ...prev,
      plans: [...prev.plans, plan],
      auditLogs: appendAudit(prev, 'line_loading_plans', plan.id, 'INSERT', null, { ...plan }),
    }));
  };

  const handleDeletePlan = async (id: string) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('line_loading_plans').delete().eq('id', id);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => {
      const old = prev.plans.find((p) => p.id === id);
      return {
        ...prev,
        plans: prev.plans.filter((p) => p.id !== id),
        auditLogs: appendAudit(prev, 'line_loading_plans', id, 'DELETE', old ? { ...old } : null, null),
      };
    });
  };

  const handleAddOp = async (standardId: string, op: Omit<ObOperation, 'id' | 'standard_id' | 'seq'>) => {
    const existing = data.operations.filter((o) => o.standard_id === standardId);
    const nextSeq = existing.reduce((m, o) => Math.max(m, o.seq), 0) + 1;
    const newSum = [...existing, op].reduce((s, o) => s + o.smv, 0);

    if (isSupabaseConfigured && supabase) {
      const { error: opErr } = await supabase.from('ob_operations').insert({
        standard_id: standardId,
        seq: nextSeq,
        name: op.name,
        machine: op.machine,
        smv: op.smv,
        workers: op.workers,
      });
      if (opErr) {
        alert(opErr.message);
        return;
      }
      const { error: stdErr } = await supabase
        .from('ie_style_standards')
        .update({ smv: newSum, status: 'DRAFT', approved_by: null, approved_at: null })
        .eq('id', standardId);
      if (stdErr) {
        alert(stdErr.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      const nextOp: ObOperation = {
        ...op,
        id: `ob-${Date.now()}`,
        standard_id: standardId,
        seq: nextSeq,
      };
      const oldStd = prev.standards.find((s) => s.id === standardId);
      return {
        ...prev,
        operations: [...prev.operations, nextOp],
        standards: prev.standards.map((s) =>
          s.id === standardId ? { ...s, smv: newSum, status: 'DRAFT', approved_by: null, approved_at: null } : s,
        ),
        auditLogs: appendAudit(prev, 'ie_style_standards', standardId, 'UPDATE_OB', { smv: oldStd?.smv }, { smv: newSum, status: 'DRAFT' }),
      };
    });
  };

  const handleDeleteOp = async (standardId: string, opId: string) => {
    const remainingOps = data.operations.filter((o) => o.id !== opId && o.standard_id === standardId);
    const newSum = Math.max(0.5, remainingOps.reduce((s, o) => s + o.smv, 0));

    if (isSupabaseConfigured && supabase) {
      const { error: delErr } = await supabase.from('ob_operations').delete().eq('id', opId);
      if (delErr) {
        alert(delErr.message);
        return;
      }
      const { error: stdErr } = await supabase
        .from('ie_style_standards')
        .update({ smv: newSum, status: 'DRAFT', approved_by: null, approved_at: null })
        .eq('id', standardId);
      if (stdErr) {
        alert(stdErr.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      operations: prev.operations.filter((o) => o.id !== opId),
      standards: prev.standards.map((s) =>
        s.id === standardId ? { ...s, smv: newSum, status: 'DRAFT', approved_by: null, approved_at: null } : s,
      ),
      auditLogs: appendAudit(prev, 'ob_operations', opId, 'DELETE', { id: opId }, null),
    }));
  };

  const handleApproveStd = async (standardId: string) => {
    const nowIso = new Date().toISOString();
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('ie_style_standards')
        .update({ status: 'APPROVED', approved_by: profile.user_id, approved_at: nowIso })
        .eq('id', standardId);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      const oldStd = prev.standards.find((s) => s.id === standardId);
      return {
        ...prev,
        standards: prev.standards.map((s) =>
          s.id === standardId
            ? { ...s, status: 'APPROVED', approved_by: profile.full_name, approved_at: nowIso }
            : s,
        ),
        auditLogs: appendAudit(prev, 'ie_style_standards', standardId, 'APPROVE', { status: oldStd?.status }, { status: 'APPROVED', smv: oldStd?.smv }),
      };
    });
  };

  return (
    <Layout profile={profile} activeRoute={route} onNavigate={setRoute} onSignOut={handleSignOut}>
      {syncError && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          Supabase load notice: {syncError}
        </div>
      )}
      {route === 'dashboard' && <DashboardPage data={data} />}
      {route === 'loading' && (
        <LineLoadingPage data={data} role={profile.role} onAddPlan={handleAddPlan} onDeletePlan={handleDeletePlan} />
      )}
      {route === 'ie' && (
        <IeStandardsPage
          data={data}
          role={profile.role}
          onAddOp={handleAddOp}
          onDeleteOp={handleDeleteOp}
          onApproveStd={handleApproveStd}
        />
      )}
      {route === 'reports' && <ReportsPage data={data} />}
      {route === 'audit' && <AuditLogPage data={data} role={profile.role} />}
    </Layout>
  );
}
