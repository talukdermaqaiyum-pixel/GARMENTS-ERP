import { useCallback, useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { Layout } from './components/Layout';
import { SignInPage } from './pages/SignInPage';
import { DashboardPage } from './pages/DashboardPage';
import { OrdersPage } from './pages/OrdersPage';
import { CapacityPage } from './pages/CapacityPage';
import { LineLoadingPage } from './pages/LineLoadingPage';
import { IeStandardsPage } from './pages/IeStandardsPage';
import { PlanningSopsPage } from './pages/PlanningSopsPage';
import { FloorOpsPage } from './pages/FloorOpsPage';
import { QualityPage } from './pages/QualityPage';
import { ReportsPage } from './pages/ReportsPage';
import { MasterDataPage } from './pages/MasterDataPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { buildSeedDataset } from './data/seedData';
import {
  lineFeedingTimeMinutes,
  standardPeakPlanEffPct,
  standardPlanningLadder,
} from './lib/ieFormulas';
import type {
  AuditLog,
  ErpDataset,
  GateStatus,
  HourlyProduction,
  IeStyleStandard,
  LineLoadingPlan,
  ObOperation,
  OrderStyle,
  Profile,
  QcInspection,
  RiskAnalysisItem,
  SamplePlanItem,
  SewingLine,
  Shift,
  TaMilestone,
  WebRoute,
} from './types/erp';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient';

const GATE_CYCLE: GateStatus[] = ['PENDING', 'OK', 'WATCH', 'RISK'];
const TA_CYCLE: TaMilestone['status'][] = ['PENDING', 'IN_PROGRESS', 'DONE', 'DELAYED'];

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
      supabase.from('orders_styles').select('*').order('ex_factory'),
      supabase.from('ie_style_standards').select('*'),
      supabase.from('ob_operations').select('*').order('seq'),
      supabase.from('line_loading_plans').select('*'),
      supabase.from('hourly_production').select('*'),
      supabase.from('npt_reasons').select('id, name'),
      supabase.from('qc_inspections').select('*'),
      supabase.from('qc_defects').select('inspection_id, defect_type_id, qty'),
      supabase.from('defect_types').select('id, name'),
      activeProfile.role === 'admin'
        ? supabase.from('audit_logs').select('*').order('occurred_at', { ascending: false }).limit(150)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (floorsRes.error) {
      setSyncError(floorsRes.error.message);
      return;
    }

    // Optional Migration 002 SOP tables (gracefully keep seed if migration 002 hasn't been applied yet)
    const [taRes, riskRes, sampleRes] = await Promise.all([
      supabase.from('ta_milestones').select('*').order('seq'),
      supabase.from('risk_analysis_items').select('*'),
      supabase.from('sample_plan_items').select('*').order('plan_date'),
    ]);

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
      sync_status: 'SYNCED',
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
    setData((prev) => ({
      floors: floorsRes.data ?? [],
      lines: (linesRes.data ?? []) as SewingLine[],
      shifts: (shiftsRes.data ?? []).map((s) => ({ ...s, net_hours: Number(s.net_hours) })) as Shift[],
      holidays: holidaysRes.data ?? [],
      orders: (ordersRes.data ?? []).map((o) => ({
        ...o,
        complexity: o.complexity ?? 'SEMI_CRITICAL',
        colors: o.colors ?? 'Assorted',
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
        is_critical: Boolean(op.is_critical),
      })) as ObOperation[],
      plans: (plansRes.data ?? []).map((pl) => ({
        ...pl,
        utilization_pct: Number(pl.utilization_pct),
        feeding_time_min: pl.feeding_time_min ? Number(pl.feeding_time_min) : undefined,
      })) as LineLoadingPlan[],
      production,
      qc,
      taMilestones: !taRes.error && taRes.data?.length ? (taRes.data as TaMilestone[]) : prev.taMilestones,
      riskAnalysis: !riskRes.error && riskRes.data?.length ? (riskRes.data as RiskAnalysisItem[]) : prev.riskAnalysis,
      samplePlan: !sampleRes.error && sampleRes.data?.length ? (sampleRes.data as SamplePlanItem[]) : prev.samplePlan,
      auditLogs,
    }));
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
      if (prof && active) setProfile(prof as Profile);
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

  const handleAddOrder = async (order: Omit<OrderStyle, 'id'>, initialSmv: number) => {
    const peakEff = standardPeakPlanEffPct(initialSmv);
    const ladder = standardPlanningLadder(initialSmv, false);
    const feedMin = Math.round(lineFeedingTimeMinutes(initialSmv, order.complexity === 'CRITICAL'));

    if (isSupabaseConfigured && supabase) {
      const { data: ordRow, error } = await supabase
        .from('orders_styles')
        .insert({
          buyer: order.buyer,
          style_id: order.style_id,
          po_no: order.po_no,
          item_category: order.item_category,
          commodity: order.commodity,
          qty: order.qty,
          ex_factory: order.ex_factory,
          gsm: order.gsm,
          dia: order.dia,
          loss_pct: order.loss_pct,
          body_area_m2: order.body_area_m2,
          status: order.status,
        })
        .select('id')
        .single();
      if (error) {
        alert(error.message);
        return;
      }
      if (ordRow) {
        await supabase.from('ie_style_standards').insert({
          order_style_id: ordRow.id,
          version: 1,
          smv: initialSmv,
          target_eff: peakEff,
          learning_curve: ladder,
          cot_min: feedMin,
          status: 'DRAFT',
        });
      }
      await loadFromSupabase(profile);
      return;
    }

    const orderId = `ord-${Date.now()}`;
    const stdId = `std-${Date.now()}`;
    setData((prev) => ({
      ...prev,
      orders: [{ ...order, id: orderId }, ...prev.orders],
      standards: [
        ...prev.standards,
        {
          id: stdId,
          order_style_id: orderId,
          version: 1,
          smv: initialSmv,
          target_eff: peakEff,
          learning_curve: ladder,
          cot_min: feedMin,
          status: 'DRAFT',
          approved_by: null,
          approved_at: null,
        },
      ],
      auditLogs: appendAudit(prev, 'orders_styles', orderId, 'INSERT', null, { style_id: order.style_id, qty: order.qty, smv: initialSmv }),
    }));
  };

  const handleAddPlan = async (plan: LineLoadingPlan) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('line_loading_plans').insert({
        line_id: plan.line_id,
        order_style_id: plan.order_style_id,
        standard_id: plan.standard_id,
        shift_id: plan.shift_id,
        start_date: plan.start_date,
        qty: plan.qty,
        projected_end: plan.projected_end,
        utilization_pct: plan.utilization_pct,
      });
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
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
        .update({ smv: newSum, target_eff: standardPeakPlanEffPct(newSum), status: 'DRAFT', approved_by: null, approved_at: null })
        .eq('id', standardId);
      if (stdErr) {
        alert(stdErr.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      const nextOp: ObOperation = { ...op, id: `ob-${Date.now()}`, standard_id: standardId, seq: nextSeq };
      const oldStd = prev.standards.find((s) => s.id === standardId);
      return {
        ...prev,
        operations: [...prev.operations, nextOp],
        standards: prev.standards.map((s) =>
          s.id === standardId
            ? { ...s, smv: newSum, target_eff: standardPeakPlanEffPct(newSum), status: 'DRAFT', approved_by: null, approved_at: null }
            : s,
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
      await supabase
        .from('ie_style_standards')
        .update({ smv: newSum, target_eff: standardPeakPlanEffPct(newSum), status: 'DRAFT', approved_by: null, approved_at: null })
        .eq('id', standardId);
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      operations: prev.operations.filter((o) => o.id !== opId),
      standards: prev.standards.map((s) =>
        s.id === standardId
          ? { ...s, smv: newSum, target_eff: standardPeakPlanEffPct(newSum), status: 'DRAFT', approved_by: null, approved_at: null }
          : s,
      ),
      auditLogs: appendAudit(prev, 'ob_operations', opId, 'DELETE', { id: opId }, null),
    }));
  };

  const handleToggleCriticalOp = (opId: string) => {
    setData((prev) => ({
      ...prev,
      operations: prev.operations.map((o) => (o.id === opId ? { ...o, is_critical: !o.is_critical } : o)),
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
          s.id === standardId ? { ...s, status: 'APPROVED', approved_by: profile.full_name, approved_at: nowIso } : s,
        ),
        auditLogs: appendAudit(prev, 'ie_style_standards', standardId, 'APPROVE', { status: oldStd?.status }, { status: 'APPROVED', smv: oldStd?.smv }),
      };
    });
  };

  const handleAddProduction = async (entry: Omit<HourlyProduction, 'id' | 'version'>) => {
    if (isSupabaseConfigured && supabase && entry.sync_status !== 'PENDING') {
      const { error } = await supabase.rpc('upsert_offline_production_log', {
        p_client_sync_id: entry.client_sync_id,
        p_line_id: entry.line_id,
        p_order_style_id: entry.order_style_id,
        p_date: entry.date,
        p_hour_slot: entry.hour_slot,
        p_good_qty: entry.good_qty,
        p_operators: entry.operators,
        p_helpers: entry.helpers,
        p_npt_min: entry.npt_min,
        p_npt_reason_id: null,
        p_remarks: entry.remarks,
        p_base_version: 1,
      });
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    const id = `prod-${Date.now()}`;
    setData((prev) => ({
      ...prev,
      production: [...prev.production, { ...entry, id, version: 1 }],
      auditLogs: appendAudit(prev, 'hourly_production', id, 'UPSERT_OFFLINE', null, { line_id: entry.line_id, good_qty: entry.good_qty, slot: entry.hour_slot }),
    }));
  };

  const handleSyncPending = () => {
    setData((prev) => ({
      ...prev,
      production: prev.production.map((p) => (p.sync_status === 'PENDING' ? { ...p, sync_status: 'SYNCED' } : p)),
    }));
  };

  const handleAddQc = async (entry: Omit<QcInspection, 'id' | 'version'>) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('qc_inspections').insert({
        client_sync_id: entry.client_sync_id,
        line_id: entry.line_id,
        order_style_id: entry.order_style_id,
        date: entry.date,
        hour_slot: entry.hour_slot,
        checked: entry.checked,
        pass_qty: entry.pass_qty,
        alter_qty: entry.alter_qty,
        reject_qty: entry.reject_qty,
        version: 1,
      });
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    const id = `qc-${Date.now()}`;
    setData((prev) => ({
      ...prev,
      qc: [...prev.qc, { ...entry, id, version: 1 }],
      auditLogs: appendAudit(prev, 'qc_inspections', id, 'INSERT', null, { checked: entry.checked, pass: entry.pass_qty }),
    }));
  };

  const handleAddTa = (item: Omit<TaMilestone, 'id'>) => {
    setData((prev) => ({
      ...prev,
      taMilestones: [...prev.taMilestones, { ...item, id: `ta-${Date.now()}` }],
    }));
  };

  const handleToggleTaStatus = (id: string) => {
    setData((prev) => ({
      ...prev,
      taMilestones: prev.taMilestones.map((m) => {
        if (m.id !== id) return m;
        const next = TA_CYCLE[(TA_CYCLE.indexOf(m.status) + 1) % TA_CYCLE.length];
        return { ...m, status: next };
      }),
    }));
  };

  const handleCycleRiskGate = (
    id: string,
    field: keyof Pick<
      RiskAnalysisItem,
      | 'pattern_status'
      | 'sample_status'
      | 'fabrics_status'
      | 'accessories_status'
      | 'machines_folders_status'
      | 'special_ops_status'
      | 'emb_print_status'
    >,
  ) => {
    setData((prev) => ({
      ...prev,
      riskAnalysis: prev.riskAnalysis.map((r) => {
        if (r.id !== id) return r;
        const next = GATE_CYCLE[(GATE_CYCLE.indexOf(r[field]) + 1) % GATE_CYCLE.length];
        return { ...r, [field]: next };
      }),
    }));
  };

  const handleAddSample = (item: Omit<SamplePlanItem, 'id'>) => {
    setData((prev) => ({
      ...prev,
      samplePlan: [{ ...item, id: `smp-${Date.now()}` }, ...prev.samplePlan],
    }));
  };

  const handleAddLine = async (line: Omit<SewingLine, 'id'>) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('sewing_lines').insert(line);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({ ...prev, lines: [...prev.lines, { ...line, id: `line-${Date.now()}` }] }));
  };

  const handleAddShift = async (shift: Omit<Shift, 'id'>) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('shifts').insert(shift);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({ ...prev, shifts: [...prev.shifts, { ...shift, id: `shift-${Date.now()}` }] }));
  };

  return (
    <Layout profile={profile} activeRoute={route} onNavigate={setRoute} onSignOut={handleSignOut}>
      {syncError && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          Supabase load notice: {syncError}
        </div>
      )}
      {route === 'dashboard' && <DashboardPage data={data} onNavigate={setRoute} />}
      {route === 'orders' && <OrdersPage data={data} role={profile.role} onAddOrder={handleAddOrder} />}
      {route === 'capacity' && <CapacityPage data={data} />}
      {route === 'loading' && (
        <LineLoadingPage data={data} role={profile.role} onAddPlan={handleAddPlan} onDeletePlan={handleDeletePlan} />
      )}
      {route === 'ie' && (
        <IeStandardsPage
          data={data}
          role={profile.role}
          onAddOp={handleAddOp}
          onDeleteOp={handleDeleteOp}
          onToggleCriticalOp={handleToggleCriticalOp}
          onApproveStd={handleApproveStd}
        />
      )}
      {route === 'sops' && (
        <PlanningSopsPage
          data={data}
          role={profile.role}
          onAddTa={handleAddTa}
          onToggleTaStatus={handleToggleTaStatus}
          onCycleRiskGate={handleCycleRiskGate}
          onAddSample={handleAddSample}
        />
      )}
      {route === 'floor' && (
        <FloorOpsPage
          data={data}
          role={profile.role}
          onAddProduction={handleAddProduction}
          onSyncPending={handleSyncPending}
        />
      )}
      {route === 'quality' && <QualityPage data={data} role={profile.role} onAddQc={handleAddQc} />}
      {route === 'reports' && <ReportsPage data={data} />}
      {route === 'master' && (
        <MasterDataPage
          data={data}
          role={profile.role}
          onAddLine={handleAddLine}
          onAddShift={handleAddShift}
        />
      )}
      {route === 'audit' && <AuditLogPage data={data} role={profile.role} />}
    </Layout>
  );
}
