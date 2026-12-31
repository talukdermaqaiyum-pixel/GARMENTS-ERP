import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Clock, Lock } from 'lucide-react';
import { Layout } from './components/Layout';
import { SignInPage } from './pages/SignInPage';
import type {
  ImportTargetType,
  ParsedColorSizeImport,
  ParsedMachineImport,
  ParsedObImport,
  ParsedOrderImport,
} from './lib/spreadsheetImport';
import { buildSeedDataset, TODAY_ISO } from './data/seedData';
import {
  DEFAULT_COT_CAP_MIN,
  calculateRampUp,
  capacityUtilizationPct,
  effectiveManpower,
  isFullDaySlot,
  lineFeedingTimeMinutes,
  peakPlanEffByTier,
  planCapacityBeforeExFactoryMin,
  requiredMinutes,
  standardPlanningLadder,
} from './lib/ieFormulas';
import {
  canOrderBeCompleted,
  canOrderBeRunning,
  deriveOrderStatus,
  getOrderPreProductionBlockers,
  isMissingColumnError,
  sumOrderShippedQty,
  sumOrderWipStageQty,
  validateProductionLineInput,
  validateWipStageDelete,
  validateWipStageSave,
} from './lib/orderLifecycle';
import {
  isAdminRole,
  isSuperAdminRole,
  type AuditLog,
  type EfficiencyBasis,
  type ErpDataset,
  type GateStatus,
  type HourlyProduction,
  type IeStyleStandard,
  type LineLoadingPlan,
  type MachineAsset,
  type ObOperation,
  type OrderStyle,
  type PoColorSize,
  type Profile,
  type QcInspection,
  type RiskAnalysisItem,
  type SamplePlanItem,
  type SewingLine,
  type Shift,
  type TaMilestone,
  type UserLineAssignment,
  type UserRole,
  type WebRoute,
  type WipStageLog,
} from './types/erp';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const OrdersPage = lazy(() => import('./pages/OrdersPage').then((m) => ({ default: m.OrdersPage })));
const CapacityPage = lazy(() => import('./pages/CapacityPage').then((m) => ({ default: m.CapacityPage })));
const LineLoadingPage = lazy(() => import('./pages/LineLoadingPage').then((m) => ({ default: m.LineLoadingPage })));
const IeStandardsPage = lazy(() => import('./pages/IeStandardsPage').then((m) => ({ default: m.IeStandardsPage })));
const PlanningSopsPage = lazy(() => import('./pages/PlanningSopsPage').then((m) => ({ default: m.PlanningSopsPage })));
const FloorOpsPage = lazy(() => import('./pages/FloorOpsPage').then((m) => ({ default: m.FloorOpsPage })));
const AndonBoardPage = lazy(() => import('./pages/AndonBoardPage').then((m) => ({ default: m.AndonBoardPage })));
const PlanVsActualPage = lazy(() => import('./pages/PlanVsActualPage').then((m) => ({ default: m.PlanVsActualPage })));
const WipPipelinePage = lazy(() => import('./pages/WipPipelinePage').then((m) => ({ default: m.WipPipelinePage })));
const MachinePoolPage = lazy(() => import('./pages/MachinePoolPage').then((m) => ({ default: m.MachinePoolPage })));
const QualityPage = lazy(() => import('./pages/QualityPage').then((m) => ({ default: m.QualityPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const MasterDataPage = lazy(() => import('./pages/MasterDataPage').then((m) => ({ default: m.MasterDataPage })));
const AuditLogPage = lazy(() => import('./pages/AuditLogPage').then((m) => ({ default: m.AuditLogPage })));
const ExcelImportModal = lazy(() =>
  import('./components/ExcelImportModal').then((m) => ({ default: m.ExcelImportModal })),
);

const GATE_CYCLE: GateStatus[] = ['PENDING', 'OK', 'WATCH', 'RISK'];
const TA_CYCLE: TaMilestone['status'][] = ['PENDING', 'IN_PROGRESS', 'DONE', 'DELAYED'];
const SAMPLE_CYCLE: SamplePlanItem['status'][] = ['PLANNED', 'SEWING', 'SUBMITTED', 'APPROVED'];

const EMPTY_DATASET: ErpDataset = {
  floors: [],
  lines: [],
  shifts: [],
  holidays: [],
  orders: [],
  standards: [],
  operations: [],
  plans: [],
  production: [],
  qc: [],
  taMilestones: [],
  riskAnalysis: [],
  samplePlan: [],
  poColorSizes: [],
  wipLogs: [],
  machinePool: [],
  profiles: [],
  userLines: [],
  auditLogs: [],
};

const isSameProfile = (a: Profile | null, b: Profile | null): boolean => {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.user_id === b.user_id &&
    a.email === b.email &&
    a.full_name === b.full_name &&
    a.role === b.role &&
    a.active === b.active
  );
};

const PageLoader = () => (
  <div className="flex min-h-[280px] items-center justify-center rounded-2xl border border-slate-200 bg-white/80 p-8 shadow-sm">
    <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
      Loading workspace module...
    </div>
  </div>
);

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [sessionReady, setSessionReady] = useState<boolean>(!isSupabaseConfigured);
  const [initialDataLoaded, setInitialDataLoaded] = useState<boolean>(!isSupabaseConfigured);
  const [route, setRoute] = useState<WebRoute>('dashboard');
  const [data, setData] = useState<ErpDataset>(() =>
    isSupabaseConfigured ? EMPTY_DATASET : buildSeedDataset(),
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [pendingAssignOrderId, setPendingAssignOrderId] = useState<string | null>(null);
  const [pendingIeOrderId, setPendingIeOrderId] = useState<string | null>(null);
  const [efficiencyBasis, setEfficiencyBasis] = useState<EfficiencyBasis>(() => {
    try {
      const saved = localStorage.getItem('mes_eff_basis');
      return saved === 'OPERATOR_ONLY' ? 'OPERATOR_ONLY' : 'HELPER_INCLUSIVE';
    } catch {
      return 'HELPER_INCLUSIVE';
    }
  });
  const [cotCapMin, setCotCapMin] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('mes_cot_cap_min'));
      return Number.isFinite(saved) && saved >= 0 && saved <= 480 ? saved : DEFAULT_COT_CAP_MIN;
    } catch {
      return DEFAULT_COT_CAP_MIN;
    }
  });
  const [nptReasonIdByName, setNptReasonIdByName] = useState<Record<string, string>>({});
  const [defectTypeIdByName, setDefectTypeIdByName] = useState<Record<string, string>>({});
  const [wipTablesMissing, setWipTablesMissing] = useState(false);
  const [machineTableMissing, setMachineTableMissing] = useState(false);
  const [factoryActive, setFactoryActive] = useState<boolean>(true);
  const [suspendedReason, setSuspendedReason] = useState<string>('');
  const [importTarget, setImportTarget] = useState<ImportTargetType | null>(null);

  const loadSeqRef = useRef(0);

  const loadFromSupabase = useCallback(async (activeProfile: Profile) => {
    if (!isSupabaseConfigured || !supabase || !activeProfile.active) return;

    const seq = ++loadSeqRef.current;

    type PageOrder = { column: string; ascending?: boolean };
    const PAGE_SIZE = 1000;
    const fetchAllRows = async <T extends Record<string, unknown>>(
      table: string,
      select = '*',
      orders: PageOrder[] = [{ column: 'id', ascending: true }],
    ): Promise<{ data: T[]; error: { code?: string; message?: string } | null }> => {
      const client = supabase!;
      const rows: T[] = [];
      let from = 0;
      for (;;) {
        let query = client.from(table).select(select);
        for (const o of orders) {
          query = query.order(o.column, { ascending: o.ascending ?? true });
        }
        const { data: batch, error } = await query.range(from, from + PAGE_SIZE - 1);
        if (error) {
          return { data: rows, error };
        }
        const page = (batch ?? []) as unknown as T[];
        rows.push(...page);
        if (page.length < PAGE_SIZE) {
          break;
        }
        from += PAGE_SIZE;
      }
      return { data: rows, error: null };
    };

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
      taRes,
      riskRes,
      sampleRes,
      poCsRes,
      wipRes,
      machineRes,
      profilesRes,
      userLinesRes,
    ] = await Promise.all([
      supabase.from('units_floors').select('id, name'),
      supabase.from('sewing_lines').select('id, code, floor_id, machines, std_operators, std_helpers, active').order('code'),
      supabase.from('shifts').select('id, name, start_time, end_time, break_min, net_hours, crosses_midnight, active'),
      supabase.from('holidays').select('id, date, name').order('date'),
      fetchAllRows<any>('orders_styles', '*', [{ column: 'ex_factory', ascending: true }, { column: 'id', ascending: true }]),
      fetchAllRows<any>('ie_style_standards', '*', [{ column: 'id', ascending: true }]),
      fetchAllRows<any>('ob_operations', '*', [{ column: 'seq', ascending: true }, { column: 'id', ascending: true }]),
      fetchAllRows<any>('line_loading_plans', '*', [{ column: 'id', ascending: true }]),
      fetchAllRows<any>('hourly_production', '*', [{ column: 'date', ascending: true }, { column: 'id', ascending: true }]),
      supabase.from('npt_reasons').select('id, name'),
      fetchAllRows<any>('qc_inspections', '*', [{ column: 'date', ascending: true }, { column: 'id', ascending: true }]),
      fetchAllRows<any>('qc_defects', 'inspection_id, defect_type_id, qty', [{ column: 'inspection_id', ascending: true }, { column: 'defect_type_id', ascending: true }]),
      supabase.from('defect_types').select('id, name'),
      isAdminRole(activeProfile.role)
        ? supabase.from('audit_logs').select('*').order('occurred_at', { ascending: false }).limit(150)
        : Promise.resolve({ data: [], error: null }),
      fetchAllRows<any>('ta_milestones', '*', [{ column: 'seq', ascending: true }, { column: 'id', ascending: true }]),
      fetchAllRows<any>('risk_analysis_items', '*', [{ column: 'id', ascending: true }]),
      fetchAllRows<any>('sample_plan_items', '*', [{ column: 'plan_date', ascending: true }, { column: 'id', ascending: true }]),
      fetchAllRows<any>('po_color_sizes', '*', [{ column: 'id', ascending: true }]),
      fetchAllRows<any>('wip_stage_logs', '*', [{ column: 'date', ascending: false }, { column: 'id', ascending: true }]),
      fetchAllRows<any>('machine_pool', '*', [{ column: 'code', ascending: true }, { column: 'id', ascending: true }]),
      isAdminRole(activeProfile.role)
        ? supabase.from('profiles').select('user_id, email, full_name, role, active').order('email')
        : Promise.resolve({ data: [activeProfile], error: null }),
      isAdminRole(activeProfile.role)
        ? supabase.from('user_lines').select('id, user_id, line_id')
        : Promise.resolve({ data: [], error: null }),
    ]);

    // Ignore stale out-of-order responses
    if (seq !== loadSeqRef.current) return;

    if (floorsRes.error) {
      setSyncError(floorsRes.error.message);
      setInitialDataLoaded(true);
      return;
    }
    const isMissingTableErr = (err: { code?: string; message?: string } | null) =>
      Boolean(err && (err.code === '42P01' || err.code === 'PGRST205' || err.message?.includes('schema cache')));
    setWipTablesMissing(isMissingTableErr(poCsRes.error) || isMissingTableErr(wipRes.error));
    setMachineTableMissing(isMissingTableErr(machineRes.error));

    // Load singleton factory_settings gracefully (migrations 016 + 021)
    let fsRes = await supabase
      .from('factory_settings')
      .select('efficiency_basis, default_cot_cap_min, factory_active, suspended_reason')
      .eq('id', 'default')
      .maybeSingle();
    if (fsRes.error && isMissingColumnError(fsRes.error)) {
      const legacy = await supabase
        .from('factory_settings')
        .select('efficiency_basis, default_cot_cap_min')
        .eq('id', 'default')
        .maybeSingle();
      fsRes = {
        ...legacy,
        data: legacy.data
          ? { ...legacy.data, factory_active: true, suspended_reason: '' }
          : null,
      } as typeof fsRes;
    }
    if (!fsRes.error && fsRes.data) {
      const row = fsRes.data as {
        efficiency_basis?: string;
        default_cot_cap_min?: number;
        factory_active?: boolean;
        suspended_reason?: string;
      };
      const nextBasis: EfficiencyBasis =
        row.efficiency_basis === 'OPERATOR_ONLY' ? 'OPERATOR_ONLY' : 'HELPER_INCLUSIVE';
      const nextCap = Number(row.default_cot_cap_min);
      setEfficiencyBasis(nextBasis);
      setFactoryActive(row.factory_active !== false);
      setSuspendedReason(String(row.suspended_reason ?? ''));
      try {
        localStorage.setItem('mes_eff_basis', nextBasis);
      } catch {
        // ignore storage errors
      }
      if (Number.isFinite(nextCap) && nextCap >= 0 && nextCap <= 480) {
        setCotCapMin(nextCap);
        try {
          localStorage.setItem('mes_cot_cap_min', String(nextCap));
        } catch {
          // ignore storage errors
        }
      }
    }

    const nptReasonById = new Map((nptReasonsRes.data ?? []).map((r) => [r.id as string, r.name as string]));
    const defectTypeById = new Map((defectTypesRes.data ?? []).map((d) => [d.id as string, d.name as string]));
    setNptReasonIdByName(
      Object.fromEntries((nptReasonsRes.data ?? []).map((r) => [String(r.name).toLowerCase(), r.id as string])),
    );
    setDefectTypeIdByName(
      Object.fromEntries((defectTypesRes.data ?? []).map((d) => [String(d.name).toLowerCase(), d.id as string])),
    );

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
      actual_hours:
        p.actual_hours != null && Number.isFinite(Number(p.actual_hours)) && Number(p.actual_hours) > 0
          ? Number(p.actual_hours)
          : null,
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
    setData({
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
        helpers: op.helpers != null ? Number(op.helpers) : 0,
        ironmen: op.ironmen != null ? Number(op.ironmen) : 0,
        remarks: op.remarks ?? 'OK',
        is_critical: Boolean(op.is_critical),
      })) as ObOperation[],
      plans: (plansRes.data ?? []).map((pl) => ({
        ...pl,
        utilization_pct: Number(pl.utilization_pct),
        feeding_time_min: pl.feeding_time_min ? Number(pl.feeding_time_min) : undefined,
      })) as LineLoadingPlan[],
      production,
      qc,
      taMilestones: !taRes.error ? ((taRes.data ?? []) as TaMilestone[]) : [],
      riskAnalysis: !riskRes.error ? ((riskRes.data ?? []) as RiskAnalysisItem[]) : [],
      samplePlan: !sampleRes.error ? ((sampleRes.data ?? []) as SamplePlanItem[]) : [],
      poColorSizes: !poCsRes.error ? ((poCsRes.data ?? []) as PoColorSize[]) : [],
      wipLogs: !wipRes.error ? ((wipRes.data ?? []) as WipStageLog[]) : [],
      machinePool: !machineRes.error ? ((machineRes.data ?? []) as MachineAsset[]) : [],
      profiles: !profilesRes.error ? ((profilesRes.data ?? []) as Profile[]) : [activeProfile],
      userLines: !userLinesRes.error ? ((userLinesRes.data ?? []) as UserLineAssignment[]) : [],
      auditLogs,
    });
    setInitialDataLoaded(true);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let active = true;
    let inFlightUserId: string | null = null;

    const syncProfileForUser = async (userId: string) => {
      if (inFlightUserId === userId) return;
      inFlightUserId = userId;
      try {
        const { data: prof } = await supabase!
          .from('profiles')
          .select('user_id, email, full_name, role, active')
          .eq('user_id', userId)
          .single();
        const licRes = await supabase!
          .from('factory_settings')
          .select('factory_active, suspended_reason')
          .eq('id', 'default')
          .maybeSingle();
        if (!licRes.error && licRes.data && active) {
          setFactoryActive(licRes.data.factory_active !== false);
          setSuspendedReason(String(licRes.data.suspended_reason ?? ''));
        }
        if (prof && active) {
          const next = prof as Profile;
          setProfile((prev) => (isSameProfile(prev, next) ? prev : next));
        }
      } finally {
        if (inFlightUserId === userId) inFlightUserId = null;
        if (active) setSessionReady(true);
      }
    };

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'TOKEN_REFRESHED') return;
      if (!session?.user) {
        setProfile(null);
        setData(EMPTY_DATASET);
        setInitialDataLoaded(false);
        setSessionReady(true);
        return;
      }
      void syncProfileForUser(session.user.id);
    });

    supabase.auth.getSession().then(({ data: sessionRes }) => {
      if (!active) return;
      const userId = sessionRes.session?.user?.id;
      if (!userId) {
        setSessionReady(true);
        return;
      }
      void syncProfileForUser(userId);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (profile?.active && isSupabaseConfigured) {
      void loadFromSupabase(profile);
    }
  }, [profile, loadFromSupabase]);

  const handleRefreshLive = useCallback(() => {
    if (!profile || !isSupabaseConfigured) return Promise.resolve();
    return loadFromSupabase(profile);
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
      setData(EMPTY_DATASET);
      setInitialDataLoaded(false);
    }
    setProfile(null);
    setRoute('dashboard');
  };

  if (!sessionReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B172A] p-6 text-slate-200">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-700/60 bg-slate-900/80 px-6 py-4 text-xs font-semibold shadow-xl">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-teal-400 border-t-transparent" />
          Restoring workspace session...
        </div>
      </div>
    );
  }

  if (!profile) {
    return <SignInPage onSignedIn={(p) => setProfile((prev) => (isSameProfile(prev, p) ? prev : p))} />;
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

  if (!factoryActive && !isSuperAdminRole(profile.role)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#162238] p-6">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center shadow-2xl">
          <Lock className="mx-auto mb-3 h-10 w-10 text-red-600" />
          <h2 className="text-lg font-bold text-slate-900">Factory Access Paused</h2>
          <p className="mt-2 text-xs text-slate-600">
            {suspendedReason ||
              'Access to this Garments MES workspace has been temporarily paused by the system owner.'}
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <button
              onClick={handleRefreshLive}
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Check Status Again
            </button>
            <button
              onClick={handleSignOut}
              className="min-h-[42px] w-full rounded-lg bg-[#087F8C] text-xs font-bold text-white"
            >
              Back to Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  const syncOrderStatusInDb = async (orderId: string, nextStatus: OrderStyle['status']) => {
    if (!isSupabaseConfigured || !supabase) return;
    const { error } = await supabase
      .from('orders_styles')
      .update({ status: nextStatus })
      .eq('id', orderId);
    if (error) {
      setSyncError(`Order status update notice: ${error.message}`);
    }
  };

  const handleQuickAssignLine = (orderId: string) => {
    setPendingAssignOrderId(orderId);
    setRoute('loading');
  };

  const handleQuickOpenIe = (orderId: string) => {
    setPendingIeOrderId(orderId);
    setRoute('ie');
  };

  const handleAddOrder = async (
    order: Omit<OrderStyle, 'id'>,
    initialSmv: number,
    options?: { skipReload?: boolean },
  ): Promise<boolean> => {
    const safeStatus: OrderStyle['status'] =
      order.status === 'Running' || order.status === 'Completed' ? 'Open' : order.status;
    const peakEff = peakPlanEffByTier(order.complexity, initialSmv);
    const ladder = standardPlanningLadder(initialSmv, false);
    const feedMin = Math.round(lineFeedingTimeMinutes(initialSmv, order.complexity === 'CRITICAL', cotCapMin));

    if (isSupabaseConfigured && supabase) {
      const basePayload = {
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
        status: safeStatus,
      };
      let { data: ordRow, error } = await supabase
        .from('orders_styles')
        .insert({ ...basePayload, complexity: order.complexity, colors: order.colors })
        .select('id')
        .single();
      if (isMissingColumnError(error)) {
        const retry = await supabase.from('orders_styles').insert(basePayload).select('id').single();
        ordRow = retry.data;
        error = retry.error;
      }
      if (error) {
        alert(error.message);
        return false;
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
      if (!options?.skipReload) {
        await loadFromSupabase(profile);
      }
      return true;
    }

    const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const stdId = `std-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setData((prev) => ({
      ...prev,
      orders: [{ ...order, status: safeStatus, id: orderId }, ...prev.orders],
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
    return true;
  };

  const handleUpdateOrderStatus = async (orderId: string, nextStatus: OrderStyle['status']) => {
    const oldOrder = data.orders.find((o) => o.id === orderId);
    if (!oldOrder || oldOrder.status === nextStatus) return;

    if (nextStatus === 'Planned') {
      const orderPlansCount = data.plans.filter((p) => p.order_style_id === orderId).length;
      if (orderPlansCount === 0) {
        alert(
          `Cannot set ${oldOrder.style_id} to Planned: allocate the order to at least one sewing line in Line Loading Gantt first.`,
        );
        return;
      }
    }

    if (nextStatus === 'Running') {
      const orderPlansCount = data.plans.filter((p) => p.order_style_id === orderId).length;
      const totalGoodQty = data.production
        .filter((p) => p.order_style_id === orderId)
        .reduce((sum, p) => sum + p.good_qty, 0);
      if (!canOrderBeRunning(orderPlansCount, totalGoodQty)) {
        alert(
          `Cannot set ${oldOrder.style_id} to Running: an order requires both a sewing line allocation and recorded production output (> 0 pcs).`,
        );
        return;
      }
    }

    if (nextStatus === 'Completed') {
      const totalShippedQty = sumOrderShippedQty(orderId, data.wipLogs);
      if (!canOrderBeCompleted(oldOrder.qty, totalShippedQty)) {
        alert(
          `Cannot set ${oldOrder.style_id} to Completed: logged Shipment (${totalShippedQty.toLocaleString()} pcs) is below Order Qty (${oldOrder.qty.toLocaleString()} pcs). Record Shipment in WIP Pipeline first.`,
        );
        return;
      }
    }

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('orders_styles')
        .update({ status: nextStatus })
        .eq('id', orderId);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o)),
      auditLogs: appendAudit(
        prev,
        'orders_styles',
        orderId,
        'STATUS_UPDATE',
        { style_id: oldOrder.style_id, status: oldOrder.status },
        { style_id: oldOrder.style_id, status: nextStatus },
      ),
    }));
  };

  const handleUpdateOrder = async (orderId: string, updates: Omit<OrderStyle, 'id'>) => {
    const oldOrder = data.orders.find((o) => o.id === orderId);
    if (!oldOrder) return;

    const totalGoodQty = data.production
      .filter((p) => p.order_style_id === orderId)
      .reduce((sum, p) => sum + p.good_qty, 0);
    const totalShippedQty = sumOrderShippedQty(orderId, data.wipLogs);
    const orderPlans = data.plans.filter((p) => p.order_style_id === orderId);
    const nextStatus = canOrderBeCompleted(updates.qty, totalShippedQty)
      ? 'Completed'
      : updates.status === 'Completed'
        ? deriveOrderStatus({
            orderQty: updates.qty,
            totalGoodQty,
            totalShippedQty,
            plans: orderPlans,
            hasOperations: data.standards.some(
              (s) => s.order_style_id === orderId && data.operations.some((op) => op.standard_id === s.id),
            ),
            hasApprovedStandard: data.standards.some((s) => s.order_style_id === orderId && s.status === 'APPROVED'),
            todayIso: TODAY_ISO,
          })
        : updates.status;

    if (nextStatus === 'Running' && !canOrderBeRunning(orderPlans.length, totalGoodQty)) {
      alert(
        `Cannot set ${updates.style_id} to Running: an order requires both a sewing line allocation and recorded production output (> 0 pcs).`,
      );
      return;
    }

    if (updates.status === 'Completed' && !canOrderBeCompleted(updates.qty, totalShippedQty)) {
      alert(
        `Cannot set ${updates.style_id} to Completed: logged Shipment (${totalShippedQty.toLocaleString()} pcs) is below Order Qty (${updates.qty.toLocaleString()} pcs).`,
      );
      return;
    }

    if (isSupabaseConfigured && supabase) {
      const basePayload = {
        buyer: updates.buyer,
        style_id: updates.style_id,
        po_no: updates.po_no,
        item_category: updates.item_category,
        commodity: updates.commodity,
        qty: updates.qty,
        ex_factory: updates.ex_factory,
        gsm: updates.gsm,
        dia: updates.dia,
        loss_pct: updates.loss_pct,
        body_area_m2: updates.body_area_m2,
        status: nextStatus,
      };
      let { error } = await supabase
        .from('orders_styles')
        .update({ ...basePayload, complexity: updates.complexity, colors: updates.colors })
        .eq('id', orderId);
      if (isMissingColumnError(error)) {
        const retry = await supabase.from('orders_styles').update(basePayload).eq('id', orderId);
        error = retry.error;
      }
      if (error) {
        alert(error.message);
        return;
      }
      if (oldOrder.complexity !== updates.complexity) {
        const linkedStd = data.standards.find((s) => s.order_style_id === orderId);
        if (linkedStd) {
          await supabase
            .from('ie_style_standards')
            .update({ target_eff: peakPlanEffByTier(updates.complexity, linkedStd.smv) })
            .eq('id', linkedStd.id);
        }
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => (o.id === orderId ? { ...updates, id: orderId, status: nextStatus } : o)),
      standards: prev.standards.map((s) =>
        s.order_style_id === orderId
          ? { ...s, target_eff: peakPlanEffByTier(updates.complexity, s.smv) }
          : s,
      ),
      plans: recomputeOrderPlansLocal(prev, orderId, undefined, updates.qty, updates.ex_factory),
      auditLogs: appendAudit(
        prev,
        'orders_styles',
        orderId,
        'UPDATE',
        { style_id: oldOrder.style_id, qty: oldOrder.qty, status: oldOrder.status },
        { style_id: updates.style_id, qty: updates.qty, status: nextStatus },
      ),
    }));
  };

  const handleDeleteOrder = async (orderId: string) => {
    const oldOrder = data.orders.find((o) => o.id === orderId);
    if (!oldOrder) return;

    if (isSupabaseConfigured && supabase) {
      // Delete child records in FK dependency order because 001_init_garments_mes.sql uses ON DELETE RESTRICT
      const hasQc = data.qc.some((q) => q.order_style_id === orderId);
      const hasProd = data.production.some((p) => p.order_style_id === orderId);
      const hasPlans = data.plans.some((p) => p.order_style_id === orderId);
      const hasStds = data.standards.some((s) => s.order_style_id === orderId);

      if (hasQc) {
        const { error: qcErr } = await supabase
          .from('qc_inspections')
          .delete()
          .eq('order_style_id', orderId);
        if (qcErr) {
          alert(`Could not remove linked QC inspections: ${qcErr.message}`);
          return;
        }
      }

      if (hasProd) {
        const { error: prodErr } = await supabase
          .from('hourly_production')
          .delete()
          .eq('order_style_id', orderId);
        if (prodErr) {
          alert(`Could not remove linked production logs: ${prodErr.message}`);
          return;
        }
      }

      if (hasPlans) {
        const { error: planErr } = await supabase
          .from('line_loading_plans')
          .delete()
          .eq('order_style_id', orderId);
        if (planErr) {
          alert(`Could not remove linked line loading plans: ${planErr.message}`);
          return;
        }
      }

      if (hasStds) {
        const { error: stdErr } = await supabase
          .from('ie_style_standards')
          .delete()
          .eq('order_style_id', orderId);
        if (stdErr) {
          alert(`Could not remove linked IE standards: ${stdErr.message}`);
          return;
        }
      }

      const { error } = await supabase.from('orders_styles').delete().eq('id', orderId);
      if (error) {
        if (error.code === '23503') {
          alert(
            `Cannot delete ${oldOrder.style_id} because linked IE/Production/QC records still exist or require Admin permission to delete. Sign in as Admin or run migration 010_order_delete_and_status_cleanup.sql.`,
          );
        } else {
          alert(error.message);
        }
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      const removedStdIds = new Set(prev.standards.filter((s) => s.order_style_id === orderId).map((s) => s.id));
      return {
        ...prev,
        orders: prev.orders.filter((o) => o.id !== orderId),
        standards: prev.standards.filter((s) => s.order_style_id !== orderId),
        operations: prev.operations.filter((op) => !removedStdIds.has(op.standard_id)),
        plans: prev.plans.filter((p) => p.order_style_id !== orderId),
        production: prev.production.filter((p) => p.order_style_id !== orderId),
        qc: prev.qc.filter((q) => q.order_style_id !== orderId),
        taMilestones: prev.taMilestones.filter((t) => t.order_style_id !== orderId),
        wipLogs: prev.wipLogs.filter((w) => w.order_style_id !== orderId),
        poColorSizes: prev.poColorSizes.filter((cs) => cs.order_style_id !== orderId),
        riskAnalysis: prev.riskAnalysis.map((r) =>
          r.order_style_id === orderId ? { ...r, order_style_id: null } : r,
        ),
        auditLogs: appendAudit(prev, 'orders_styles', orderId, 'DELETE', { style_id: oldOrder.style_id, po_no: oldOrder.po_no }, null),
      };
    });
  };

  const handleAddPlan = async (plan: LineLoadingPlan) => {
    const targetOrder = data.orders.find((o) => o.id === plan.order_style_id);
    const preProd = getOrderPreProductionBlockers(plan.order_style_id, data.riskAnalysis, data.taMilestones);
    if (preProd.isBlocked) {
      const reasons = [
        preProd.riskGates.length > 0 ? `RISK gate(s): ${preProd.riskGates.join(', ')}` : null,
        preProd.delayedMilestones.length > 0 ? `DELAYED T&A: ${preProd.delayedMilestones.join(', ')}` : null,
      ].filter(Boolean);
      alert(
        `Line loading blocked for ${targetOrder?.style_id ?? plan.order_style_id}: unresolved pre-production blockers (${reasons.join(' | ')}). Resolve them in Planning SOPs first.`,
      );
      return;
    }
    const totalGoodQty = data.production
      .filter((p) => p.order_style_id === plan.order_style_id)
      .reduce((sum, p) => sum + p.good_qty, 0);
    const totalShippedQty = sumOrderShippedQty(plan.order_style_id, data.wipLogs);
    const nextPlansForOrder = [...data.plans.filter((p) => p.order_style_id === plan.order_style_id), plan];
    const nextStatus = deriveOrderStatus({
      orderQty: targetOrder?.qty ?? plan.qty,
      totalGoodQty,
      totalShippedQty,
      plans: nextPlansForOrder,
      hasOperations: true,
      hasApprovedStandard: true,
      todayIso: TODAY_ISO,
    });

    if (isSupabaseConfigured && supabase) {
      const basePayload = {
        line_id: plan.line_id,
        order_style_id: plan.order_style_id,
        standard_id: plan.standard_id,
        shift_id: plan.shift_id,
        start_date: plan.start_date,
        qty: plan.qty,
        projected_end: plan.projected_end,
        utilization_pct: plan.utilization_pct,
      };
      let { error } = await supabase.from('line_loading_plans').insert({
        ...basePayload,
        is_repeat_style: Boolean(plan.is_repeat_style),
        changeover_type: plan.changeover_type ?? 'STANDARD',
        feeding_time_min: plan.feeding_time_min ?? 0,
        prev_balance_shifted: Boolean(plan.prev_balance_shifted),
      });
      if (isMissingColumnError(error)) {
        const retry = await supabase.from('line_loading_plans').insert(basePayload);
        error = retry.error;
      }
      if (error) {
        alert(error.message);
        return;
      }
      if (targetOrder && targetOrder.status !== nextStatus) {
        await syncOrderStatusInDb(plan.order_style_id, nextStatus);
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      plans: [...prev.plans, plan],
      orders: prev.orders.map((o) => (o.id === plan.order_style_id ? { ...o, status: nextStatus } : o)),
      auditLogs: appendAudit(prev, 'line_loading_plans', plan.id, 'INSERT', null, {
        ...plan,
        order_status_after: nextStatus,
      }),
    }));
  };

  const handleUpdatePlan = async (plan: LineLoadingPlan) => {
    const oldPlan = data.plans.find((p) => p.id === plan.id);
    const targetOrder = data.orders.find((o) => o.id === plan.order_style_id);
    const preProd = getOrderPreProductionBlockers(plan.order_style_id, data.riskAnalysis, data.taMilestones);
    if (preProd.isBlocked) {
      const reasons = [
        preProd.riskGates.length > 0 ? `RISK gate(s): ${preProd.riskGates.join(', ')}` : null,
        preProd.delayedMilestones.length > 0 ? `DELAYED T&A: ${preProd.delayedMilestones.join(', ')}` : null,
      ].filter(Boolean);
      alert(
        `Line loading update blocked for ${targetOrder?.style_id ?? plan.order_style_id}: unresolved pre-production blockers (${reasons.join(' | ')}). Resolve them in Planning SOPs first.`,
      );
      return;
    }
    const affectedOrderIds = new Set<string>([plan.order_style_id]);
    if (oldPlan && oldPlan.order_style_id !== plan.order_style_id) {
      affectedOrderIds.add(oldPlan.order_style_id);
    }

    const updatedPlansAll = data.plans.map((p) => (p.id === plan.id ? plan : p));
    const statusMap = new Map<string, OrderStyle['status']>();
    affectedOrderIds.forEach((oid) => {
      const ord = data.orders.find((o) => o.id === oid);
      if (!ord) return;
      const totalGoodQty = data.production
        .filter((p) => p.order_style_id === oid)
        .reduce((sum, p) => sum + p.good_qty, 0);
      const totalShippedQty = sumOrderShippedQty(oid, data.wipLogs);
      const nextStatus = deriveOrderStatus({
        orderQty: ord.qty,
        totalGoodQty,
        totalShippedQty,
        plans: updatedPlansAll.filter((p) => p.order_style_id === oid),
        hasOperations: data.standards.some(
          (s) => s.order_style_id === oid && data.operations.some((op) => op.standard_id === s.id),
        ),
        hasApprovedStandard: data.standards.some(
          (s) => s.order_style_id === oid && s.status === 'APPROVED',
        ),
        todayIso: TODAY_ISO,
      });
      statusMap.set(oid, nextStatus);
    });

    if (isSupabaseConfigured && supabase) {
      const basePayload = {
        line_id: plan.line_id,
        order_style_id: plan.order_style_id,
        standard_id: plan.standard_id,
        shift_id: plan.shift_id,
        start_date: plan.start_date,
        qty: plan.qty,
        projected_end: plan.projected_end,
        utilization_pct: plan.utilization_pct,
      };
      let { error } = await supabase
        .from('line_loading_plans')
        .update({
          ...basePayload,
          is_repeat_style: Boolean(plan.is_repeat_style),
          changeover_type: plan.changeover_type ?? 'STANDARD',
          feeding_time_min: plan.feeding_time_min ?? 0,
          prev_balance_shifted: Boolean(plan.prev_balance_shifted),
        })
        .eq('id', plan.id);
      if (isMissingColumnError(error)) {
        const retry = await supabase.from('line_loading_plans').update(basePayload).eq('id', plan.id);
        error = retry.error;
      }
      if (error) {
        alert(error.message);
        return;
      }
      for (const [oid, st] of statusMap.entries()) {
        const ord = data.orders.find((o) => o.id === oid);
        if (ord && ord.status !== st) {
          await syncOrderStatusInDb(oid, st);
        }
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      plans: prev.plans.map((p) => (p.id === plan.id ? plan : p)),
      orders: prev.orders.map((o) => {
        const nextSt = statusMap.get(o.id);
        return nextSt ? { ...o, status: nextSt } : o;
      }),
      auditLogs: appendAudit(
        prev,
        'line_loading_plans',
        plan.id,
        'UPDATE',
        oldPlan ? { ...oldPlan } : null,
        { ...plan },
      ),
    }));
  };

  const handleDeletePlan = async (id: string) => {
    const old = data.plans.find((p) => p.id === id);
    const affectedOrderId = old?.order_style_id;
    const remainingPlans = affectedOrderId
      ? data.plans.filter((p) => p.id !== id && p.order_style_id === affectedOrderId)
      : [];
    const affectedOrder = affectedOrderId ? data.orders.find((o) => o.id === affectedOrderId) : null;
    const nextStatus =
      affectedOrder && affectedOrderId
        ? deriveOrderStatus({
            orderQty: affectedOrder.qty,
            totalGoodQty: data.production
              .filter((p) => p.order_style_id === affectedOrderId)
              .reduce((sum, p) => sum + p.good_qty, 0),
            totalShippedQty: sumOrderShippedQty(affectedOrderId, data.wipLogs),
            plans: remainingPlans,
            hasOperations: data.standards.some(
              (s) => s.order_style_id === affectedOrderId && data.operations.some((op) => op.standard_id === s.id),
            ),
            hasApprovedStandard: data.standards.some(
              (s) => s.order_style_id === affectedOrderId && s.status === 'APPROVED',
            ),
            todayIso: TODAY_ISO,
          })
        : null;

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('line_loading_plans').delete().eq('id', id);
      if (error) {
        alert(error.message);
        return;
      }
      if (affectedOrderId && nextStatus && affectedOrder?.status !== nextStatus) {
        await syncOrderStatusInDb(affectedOrderId, nextStatus);
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      plans: prev.plans.filter((p) => p.id !== id),
      orders:
        affectedOrderId && nextStatus
          ? prev.orders.map((o) => (o.id === affectedOrderId ? { ...o, status: nextStatus } : o))
          : prev.orders,
      auditLogs: appendAudit(
        prev,
        'line_loading_plans',
        id,
        'DELETE',
        old ? { ...old } : null,
        nextStatus ? { order_status_after: nextStatus } : null,
      ),
    }));
  };

  const recomputeOrderPlansLocal = (
    prev: ErpDataset,
    orderId: string,
    overrideSmv?: number,
    overrideOrderQty?: number,
    overrideExFactory?: string,
  ): LineLoadingPlan[] => {
    const order = prev.orders.find((o) => o.id === orderId);
    if (!order) return prev.plans;
    const holidaySet = new Set(prev.holidays.map((h) => h.date));
    const exFact = overrideExFactory ?? order.ex_factory;
    return prev.plans.map((pl) => {
      if (pl.order_style_id !== orderId) return pl;
      const line = prev.lines.find((l) => l.id === pl.line_id);
      const shift = prev.shifts.find((s) => s.id === pl.shift_id);
      const std = prev.standards.find((s) => s.id === pl.standard_id);
      if (!line || !shift || !std) return pl;
      const smv = overrideSmv ?? std.smv;
      const eff = peakPlanEffByTier(order.complexity, smv);
      const ladder = standardPlanningLadder(smv, Boolean(pl.is_repeat_style));
      const manpower = effectiveManpower(line.std_operators, line.std_helpers, efficiencyBasis);
      const qty = overrideOrderQty !== undefined && prev.plans.filter((x) => x.order_style_id === orderId).length === 1
        ? overrideOrderQty
        : pl.qty;
      const feedingMin = Math.round(lineFeedingTimeMinutes(smv, pl.changeover_type === 'EASY_TO_CRITICAL', cotCapMin));
      const ramp = calculateRampUp({
        orderQty: qty,
        manpower,
        workingHours: shift.net_hours,
        targetEffPct: eff,
        smvMin: smv,
        learningCurve: ladder,
        startDate: pl.start_date,
        holidays: holidaySet,
        feedingTimeMin: feedingMin,
      });
      const availBeforeEx = planCapacityBeforeExFactoryMin({
        startDate: pl.start_date,
        exFactory: exFact,
        manpower,
        workingHours: shift.net_hours,
        targetEffPct: eff,
        learningCurve: ladder,
        holidays: holidaySet,
        feedingTimeMin: feedingMin,
      });
      const denom = availBeforeEx > 0 ? availBeforeEx : ramp.effectiveNetCapacityMin;
      return {
        ...pl,
        qty,
        projected_end: ramp.projectedEndDate,
        utilization_pct: capacityUtilizationPct(requiredMinutes(qty, smv), denom),
        feeding_time_min: feedingMin,
      };
    });
  };

  const handleAddOp = async (standardId: string, op: Omit<ObOperation, 'id' | 'standard_id' | 'seq'>) => {
    const existing = data.operations.filter((o) => o.standard_id === standardId);
    const nextSeq = existing.reduce((m, o) => Math.max(m, o.seq), 0) + 1;
    const newSum = [...existing, op].reduce((s, o) => s + o.smv, 0);
    const targetStd = data.standards.find((s) => s.id === standardId);
    const linkedOrder = targetStd ? data.orders.find((o) => o.id === targetStd.order_style_id) : null;
    const shouldMoveInPlanning = linkedOrder?.status === 'Open';

    if (isSupabaseConfigured && supabase) {
      const baseOpPayload = {
        standard_id: standardId,
        seq: nextSeq,
        name: op.name,
        machine: op.machine,
        smv: op.smv,
        workers: op.workers,
      };
      let { error: opErr } = await supabase
        .from('ob_operations')
        .insert({
          ...baseOpPayload,
          helpers: Math.max(0, Math.round(op.helpers ?? 0)),
          ironmen: Math.max(0, Math.round(op.ironmen ?? 0)),
          remarks: op.remarks ?? 'OK',
          is_critical: Boolean(op.is_critical),
        });
      if (isMissingColumnError(opErr)) {
        const retryWithoutIron = await supabase
          .from('ob_operations')
          .insert({
            ...baseOpPayload,
            helpers: Math.max(0, Math.round(op.helpers ?? 0)),
            remarks: op.remarks ?? 'OK',
            is_critical: Boolean(op.is_critical),
          });
        opErr = retryWithoutIron.error;
        if (isMissingColumnError(opErr)) {
          const retryWithCrit = await supabase
            .from('ob_operations')
            .insert({ ...baseOpPayload, is_critical: Boolean(op.is_critical) });
          opErr = retryWithCrit.error;
          if (isMissingColumnError(opErr)) {
            const retry = await supabase.from('ob_operations').insert(baseOpPayload);
            opErr = retry.error;
          }
        }
      }
      if (opErr) {
        const msg = opErr.message.includes('ob_operations_workers_check')
          ? 'Database still requires Op > 0. Run supabase/migrations/018_ob_allow_zero_operators.sql in Supabase SQL Editor to allow standalone H/P or Ironman rows (Op = 0).'
          : opErr.message;
        alert(msg);
        return;
      }
      const tierEff = peakPlanEffByTier(linkedOrder?.complexity, newSum);
      const { error: stdErr } = await supabase
        .from('ie_style_standards')
        .update({ smv: newSum, target_eff: tierEff, status: 'DRAFT', approved_by: null, approved_at: null })
        .eq('id', standardId);
      if (stdErr) {
        alert(stdErr.message);
        return;
      }
      if (linkedOrder && shouldMoveInPlanning) {
        await syncOrderStatusInDb(linkedOrder.id, 'In Planning');
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      const nextOp: ObOperation = { ...op, id: `ob-${Date.now()}`, standard_id: standardId, seq: nextSeq };
      const oldStd = prev.standards.find((s) => s.id === standardId);
      const tierEff = peakPlanEffByTier(linkedOrder?.complexity, newSum);
      return {
        ...prev,
        operations: [...prev.operations, nextOp],
        standards: prev.standards.map((s) =>
          s.id === standardId
            ? { ...s, smv: newSum, target_eff: tierEff, status: 'DRAFT', approved_by: null, approved_at: null }
            : s,
        ),
        plans: linkedOrder ? recomputeOrderPlansLocal(prev, linkedOrder.id, newSum) : prev.plans,
        orders:
          linkedOrder && shouldMoveInPlanning
            ? prev.orders.map((o) => (o.id === linkedOrder.id ? { ...o, status: 'In Planning' } : o))
            : prev.orders,
        auditLogs: appendAudit(prev, 'ie_style_standards', standardId, 'UPDATE_OB', { smv: oldStd?.smv }, { smv: newSum, status: 'DRAFT' }),
      };
    });
  };

  const handleDeleteOp = async (standardId: string, opId: string) => {
    const targetStd = data.standards.find((s) => s.id === standardId);
    const linkedOrder = targetStd ? data.orders.find((o) => o.id === targetStd.order_style_id) : null;
    const remainingOps = data.operations.filter((o) => o.id !== opId && o.standard_id === standardId);
    // Preserve header SMV if the very last OB operation is deleted instead of forcing 0.5
    const newSum = remainingOps.length > 0
      ? remainingOps.reduce((s, o) => s + o.smv, 0)
      : Math.max(0.5, targetStd?.smv ?? 0.5);
    const tierEff = peakPlanEffByTier(linkedOrder?.complexity, newSum);

    if (isSupabaseConfigured && supabase) {
      const { error: delErr } = await supabase.from('ob_operations').delete().eq('id', opId);
      if (delErr) {
        alert(delErr.message);
        return;
      }
      await supabase
        .from('ie_style_standards')
        .update({ smv: newSum, target_eff: tierEff, status: 'DRAFT', approved_by: null, approved_at: null })
        .eq('id', standardId);
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      operations: prev.operations.filter((o) => o.id !== opId),
      standards: prev.standards.map((s) =>
        s.id === standardId
          ? { ...s, smv: newSum, target_eff: tierEff, status: 'DRAFT', approved_by: null, approved_at: null }
          : s,
      ),
      plans: targetStd ? recomputeOrderPlansLocal(prev, targetStd.order_style_id, newSum) : prev.plans,
      auditLogs: appendAudit(prev, 'ob_operations', opId, 'DELETE', { id: opId }, { smv_after: newSum }),
    }));
  };

  const handleUpdateOp = async (
    standardId: string,
    opId: string,
    updates: Partial<Omit<ObOperation, 'id' | 'standard_id' | 'seq'>>,
  ) => {
    const existing = data.operations.filter((o) => o.standard_id === standardId);
    const updatedList = existing.map((o) => (o.id === opId ? { ...o, ...updates } : o));
    const newSum = Number(updatedList.reduce((s, o) => s + o.smv, 0).toFixed(4));
    const targetStd = data.standards.find((s) => s.id === standardId);
    const linkedOrder = targetStd ? data.orders.find((o) => o.id === targetStd.order_style_id) : null;
    const tierEff = peakPlanEffByTier(linkedOrder?.complexity, newSum);

    if (isSupabaseConfigured && supabase) {
      const basePatch: Record<string, unknown> = {};
      if (updates.name !== undefined) basePatch.name = updates.name;
      if (updates.machine !== undefined) basePatch.machine = updates.machine;
      if (updates.smv !== undefined) basePatch.smv = updates.smv;
      if (updates.workers !== undefined) basePatch.workers = updates.workers;
      if (updates.is_critical !== undefined) basePatch.is_critical = Boolean(updates.is_critical);

      const fullPatch: Record<string, unknown> = { ...basePatch };
      if (updates.helpers !== undefined) fullPatch.helpers = Math.max(0, Math.round(updates.helpers));
      if (updates.ironmen !== undefined) fullPatch.ironmen = Math.max(0, Math.round(updates.ironmen));
      if (updates.remarks !== undefined) fullPatch.remarks = updates.remarks;

      let { error } = await supabase.from('ob_operations').update(fullPatch).eq('id', opId);
      if (isMissingColumnError(error)) {
        const { ironmen: _ir, ...withoutIron } = fullPatch;
        const retry1 = await supabase.from('ob_operations').update(withoutIron).eq('id', opId);
        error = retry1.error;
        if (isMissingColumnError(error)) {
          const retry2 = await supabase.from('ob_operations').update(basePatch).eq('id', opId);
          error = retry2.error;
        }
      }
      if (error) {
        const msg = error.message.includes('ob_operations_workers_check')
          ? 'Database still requires Op > 0. Run supabase/migrations/018_ob_allow_zero_operators.sql in Supabase SQL Editor to allow standalone H/P or Ironman rows (Op = 0).'
          : error.message;
        alert(msg);
        return;
      }
      if (updates.smv !== undefined && Math.abs(newSum - (targetStd?.smv ?? 0)) > 1e-4) {
        await supabase
          .from('ie_style_standards')
          .update({ smv: newSum, target_eff: tierEff, status: 'DRAFT', approved_by: null, approved_at: null })
          .eq('id', standardId);
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      operations: prev.operations.map((o) => (o.id === opId ? { ...o, ...updates } : o)),
      standards:
        updates.smv !== undefined
          ? prev.standards.map((s) =>
              s.id === standardId
                ? { ...s, smv: newSum, target_eff: tierEff, status: 'DRAFT', approved_by: null, approved_at: null }
                : s,
            )
          : prev.standards,
      plans: linkedOrder && updates.smv !== undefined ? recomputeOrderPlansLocal(prev, linkedOrder.id, newSum) : prev.plans,
    }));
  };

  const handleToggleCriticalOp = async (opId: string) => {
    const current = data.operations.find((o) => o.id === opId);
    if (!current) return;
    const nextVal = !current.is_critical;

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('ob_operations')
        .update({ is_critical: nextVal })
        .eq('id', opId);
      if (error && !isMissingColumnError(error)) {
        alert(error.message);
        return;
      }
    }

    setData((prev) => ({
      ...prev,
      operations: prev.operations.map((o) => (o.id === opId ? { ...o, is_critical: nextVal } : o)),
    }));
  };

  const handleApproveStd = async (standardId: string) => {
    const nowIso = new Date().toISOString();
    const targetStd = data.standards.find((s) => s.id === standardId);
    const stdOps = data.operations.filter((o) => o.standard_id === standardId);
    const opSum = Number(stdOps.reduce((s, o) => s + o.smv, 0).toFixed(4));
    if (stdOps.length === 0 || opSum <= 0) {
      alert('SMV cannot be approved without operations. Add Operation Breakdown (OB) operations first.');
      return;
    }
    const linkedOrder = targetStd ? data.orders.find((o) => o.id === targetStd.order_style_id) : null;
    const shouldMoveInPlanning = linkedOrder?.status === 'Open';
    const tierEff = peakPlanEffByTier(linkedOrder?.complexity, opSum);

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('ie_style_standards')
        .update({ smv: opSum, target_eff: tierEff, status: 'APPROVED', approved_by: profile.user_id, approved_at: nowIso })
        .eq('id', standardId);
      if (error) {
        alert(error.message);
        return;
      }
      if (linkedOrder && shouldMoveInPlanning) {
        await syncOrderStatusInDb(linkedOrder.id, 'In Planning');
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
            ? { ...s, smv: opSum, target_eff: tierEff, status: 'APPROVED', approved_by: profile.full_name, approved_at: nowIso }
            : s,
        ),
        orders:
          linkedOrder && shouldMoveInPlanning
            ? prev.orders.map((o) => (o.id === linkedOrder.id ? { ...o, status: 'In Planning' } : o))
            : prev.orders,
        auditLogs: appendAudit(prev, 'ie_style_standards', standardId, 'APPROVE', { status: oldStd?.status }, { status: 'APPROVED', smv: opSum, target_eff: tierEff }),
      };
    });
  };

  const handleSaveQuickSmv = async (
    standardId: string,
    payload: { smv: number; targetEff: number; cotMin: number; approve: boolean },
  ) => {
    const nowIso = new Date().toISOString();
    const targetStd = data.standards.find((s) => s.id === standardId);
    const linkedOrder = targetStd ? data.orders.find((o) => o.id === targetStd.order_style_id) : null;
    const shouldMoveInPlanning = linkedOrder?.status === 'Open';
    const nextStatus: IeStyleStandard['status'] = payload.approve ? 'APPROVED' : 'DRAFT';

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('ie_style_standards')
        .update({
          smv: payload.smv,
          target_eff: payload.targetEff,
          cot_min: payload.cotMin,
          status: nextStatus,
          approved_by: payload.approve ? profile.user_id : null,
          approved_at: payload.approve ? nowIso : null,
        })
        .eq('id', standardId);
      if (error) {
        alert(error.message);
        return;
      }
      if (linkedOrder && shouldMoveInPlanning) {
        await syncOrderStatusInDb(linkedOrder.id, 'In Planning');
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      standards: prev.standards.map((s) =>
        s.id === standardId
          ? {
              ...s,
              smv: payload.smv,
              target_eff: payload.targetEff,
              cot_min: payload.cotMin,
              status: nextStatus,
              approved_by: payload.approve ? profile.full_name : null,
              approved_at: payload.approve ? nowIso : null,
            }
          : s,
      ),
      plans: linkedOrder ? recomputeOrderPlansLocal(prev, linkedOrder.id, payload.smv) : prev.plans,
      orders:
        linkedOrder && shouldMoveInPlanning
          ? prev.orders.map((o) => (o.id === linkedOrder.id ? { ...o, status: 'In Planning' } : o))
          : prev.orders,
      auditLogs: appendAudit(
        prev,
        'ie_style_standards',
        standardId,
        payload.approve ? 'QUICK_SMV_APPROVE' : 'QUICK_SMV_DRAFT',
        { smv: targetStd?.smv, status: targetStd?.status },
        { smv: payload.smv, target_eff: payload.targetEff, cot_min: payload.cotMin, status: nextStatus },
      ),
    }));
  };

  const handleUpdateFactorySettings = async (updates: { efficiencyBasis?: EfficiencyBasis; cotCapMin?: number }) => {
    const nextBasis = updates.efficiencyBasis ?? efficiencyBasis;
    const nextCap = updates.cotCapMin !== undefined ? Math.max(0, Math.min(480, Math.round(updates.cotCapMin))) : cotCapMin;
    setEfficiencyBasis(nextBasis);
    setCotCapMin(nextCap);
    try {
      localStorage.setItem('mes_eff_basis', nextBasis);
      localStorage.setItem('mes_cot_cap_min', String(nextCap));
    } catch {
      // ignore storage errors
    }

    if (isSupabaseConfigured && supabase && isAdminRole(profile.role)) {
      const { error } = await supabase
        .from('factory_settings')
        .upsert({
          id: 'default',
          efficiency_basis: nextBasis,
          default_cot_cap_min: nextCap,
          updated_by: profile.user_id,
          updated_at: new Date().toISOString(),
        });
      // Ignore missing-table error gracefully until migration 016 is run
      if (error && error.code !== '42P01' && error.code !== 'PGRST205' && !error.message?.includes('schema cache')) {
        alert(error.message);
      }
    }
  };

  const handleUpdateFactoryLicense = async (nextActive: boolean, nextReason: string) => {
    if (!isSuperAdminRole(profile.role)) return;
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('factory_settings')
        .upsert({
          id: 'default',
          efficiency_basis: efficiencyBasis,
          default_cot_cap_min: cotCapMin,
          factory_active: nextActive,
          suspended_reason: nextActive ? '' : nextReason.trim(),
          updated_by: profile.user_id,
          updated_at: new Date().toISOString(),
        });
      if (error) {
        if (isMissingColumnError(error)) {
          alert('Run supabase/migrations/021_super_admin_and_system_license.sql in Supabase SQL Editor first to enable the Factory License Lock.');
        } else {
          alert(error.message);
        }
        return;
      }
    }
    setFactoryActive(nextActive);
    setSuspendedReason(nextActive ? '' : nextReason.trim());
  };

  const handleAddProduction = async (
    entry: Omit<HourlyProduction, 'id' | 'version'>,
    editEntryId?: string,
    options?: { skipReload?: boolean },
  ): Promise<boolean> => {
    const isAllocatedToLine = data.plans.some(
      (p) => p.line_id === entry.line_id && p.order_style_id === entry.order_style_id,
    );
    if (!isAllocatedToLine) {
      const lineCode = data.lines.find((l) => l.id === entry.line_id)?.code ?? entry.line_id;
      const styleCode = data.orders.find((o) => o.id === entry.order_style_id)?.style_id ?? entry.order_style_id;
      alert(
        `Production entry blocked: ${styleCode} is not allocated to Line ${lineCode}. Allocate this style in Line Loading Gantt first.`,
      );
      return false;
    }
    const existingSlot =
      (editEntryId ? data.production.find((p) => p.id === editEntryId) : undefined) ??
      data.production.find(
        (p) =>
          p.line_id === entry.line_id &&
          p.order_style_id === entry.order_style_id &&
          p.date === entry.date &&
          p.hour_slot === entry.hour_slot,
      );
    const incomingFullDay = isFullDaySlot(entry.hour_slot);
    const mixedModeConflict = data.production.some(
      (p) =>
        p.id !== existingSlot?.id &&
        p.line_id === entry.line_id &&
        p.order_style_id === entry.order_style_id &&
        p.date === entry.date &&
        isFullDaySlot(p.hour_slot) !== incomingFullDay,
    );
    if (mixedModeConflict) {
      alert(
        incomingFullDay
          ? `Production entry blocked: hourly entries already exist on ${entry.date} for this line and style. Delete the hourly rows before logging a FULL_DAY total to prevent double-counting.`
          : `Production entry blocked: a FULL_DAY entry already exists on ${entry.date} for this line and style. Delete the FULL_DAY row before logging hourly slots to prevent double-counting.`,
      );
      return false;
    }
    const targetOrder = data.orders.find((o) => o.id === entry.order_style_id);
    const prevGoodQtyWithoutSlot = data.production
      .filter((p) => p.order_style_id === entry.order_style_id && p.id !== existingSlot?.id)
      .reduce((sum, p) => sum + p.good_qty, 0);
    const inputTotal = sumOrderWipStageQty(entry.order_style_id, 'INPUT', data.wipLogs);
    const finishingTotal = sumOrderWipStageQty(entry.order_style_id, 'FINISHING', data.wipLogs);
    const lineInputCheck = validateProductionLineInput({
      goodQty: entry.good_qty,
      inputTotal,
      otherSewingTotal: prevGoodQtyWithoutSlot,
      finishingTotal,
      isUpdate: Boolean(existingSlot),
    });
    if (!lineInputCheck.valid) {
      alert(lineInputCheck.error ?? 'Sewing output exceeds available Line Input.');
      return false;
    }
    const totalGoodQty = prevGoodQtyWithoutSlot + entry.good_qty;
    const totalShippedQty = targetOrder ? sumOrderShippedQty(targetOrder.id, data.wipLogs) : 0;
    const nextStatus: OrderStyle['status'] | null = targetOrder
      ? deriveOrderStatus({
          orderQty: targetOrder.qty,
          totalGoodQty,
          totalShippedQty,
          plans: data.plans.filter((pl) => pl.order_style_id === targetOrder.id),
          hasOperations: data.operations.some((op) =>
            data.standards.some((st) => st.id === op.standard_id && st.order_style_id === targetOrder.id),
          ),
          hasApprovedStandard: data.standards.some(
            (st) => st.order_style_id === targetOrder.id && st.status === 'APPROVED',
          ),
          todayIso: TODAY_ISO,
        })
      : null;
    const nptReasonId = entry.npt_reason_name
      ? nptReasonIdByName[entry.npt_reason_name.toLowerCase()] ?? null
      : null;

    if (isSupabaseConfigured && supabase && entry.sync_status !== 'PENDING') {
      const normalizedActualHours =
        entry.actual_hours != null && Number.isFinite(entry.actual_hours) && entry.actual_hours > 0 && entry.actual_hours <= 24
          ? Number(entry.actual_hours)
          : null;
      const isMissingActualHoursCol = (err: { code?: string; message?: string } | null) =>
        Boolean(
          err &&
            (err.code === '42703' ||
              err.code === 'PGRST204' ||
              (err.message ?? '').toLowerCase().includes('actual_hours')),
        );
      if (existingSlot) {
        // Direct UPDATE avoids upsert_offline_production_log returning CONFLICT on matching client_sync_id
        const baseUpdate = {
          line_id: entry.line_id,
          order_style_id: entry.order_style_id,
          date: entry.date,
          hour_slot: entry.hour_slot,
          good_qty: entry.good_qty,
          operators: entry.operators,
          helpers: entry.helpers,
          npt_min: entry.npt_min,
          npt_reason_id: nptReasonId,
          remarks: entry.remarks,
          version: existingSlot.version + 1,
        };
        let { error: updErr } = await supabase
          .from('hourly_production')
          .update({ ...baseUpdate, actual_hours: normalizedActualHours })
          .eq('id', existingSlot.id);
        if (isMissingActualHoursCol(updErr)) {
          const retry = await supabase
            .from('hourly_production')
            .update(baseUpdate)
            .eq('id', existingSlot.id);
          updErr = retry.error;
        }
        if (updErr) {
          alert(updErr.message);
          return false;
        }
      } else {
        const baseRpcPayload = {
          p_client_sync_id: entry.client_sync_id,
          p_line_id: entry.line_id,
          p_order_style_id: entry.order_style_id,
          p_date: entry.date,
          p_hour_slot: entry.hour_slot,
          p_good_qty: entry.good_qty,
          p_operators: entry.operators,
          p_helpers: entry.helpers,
          p_npt_min: entry.npt_min,
          p_npt_reason_id: nptReasonId,
          p_remarks: entry.remarks,
          p_base_version: 1,
        };
        let { data: rpcRes, error } = await supabase.rpc('upsert_offline_production_log', {
          ...baseRpcPayload,
          p_actual_hours: normalizedActualHours,
        });
        let usedLegacyRpc = false;
        if (
          error &&
          (error.code === 'PGRST202' ||
            (error.message ?? '').toLowerCase().includes('p_actual_hours'))
        ) {
          usedLegacyRpc = true;
          const legacyRes = await supabase.rpc('upsert_offline_production_log', baseRpcPayload);
          rpcRes = legacyRes.data;
          error = legacyRes.error;
        }
        if (error) {
          alert(error.message);
          return false;
        }
        if (rpcRes && typeof rpcRes === 'object' && 'status' in rpcRes && (rpcRes as { status: string }).status === 'CONFLICT') {
          alert('Version conflict detected on server for this slot. Refreshing latest data.');
          if (!options?.skipReload) {
            await loadFromSupabase(profile);
          }
          return false;
        }
        if (
          usedLegacyRpc &&
          normalizedActualHours != null &&
          rpcRes &&
          typeof rpcRes === 'object' &&
          'id' in rpcRes &&
          typeof (rpcRes as { id?: unknown }).id === 'string'
        ) {
          const { error: hrsErr } = await supabase
            .from('hourly_production')
            .update({ actual_hours: normalizedActualHours })
            .eq('id', (rpcRes as { id: string }).id);
          if (hrsErr && !isMissingActualHoursCol(hrsErr)) {
            console.warn('Could not update actual_hours:', hrsErr.message);
          }
        }
      }
      if (targetOrder && nextStatus && targetOrder.status !== nextStatus) {
        await syncOrderStatusInDb(targetOrder.id, nextStatus);
      }
      if (!options?.skipReload) {
        await loadFromSupabase(profile);
      }
      return true;
    }

    const id = existingSlot?.id ?? `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextEntry: HourlyProduction = {
      ...entry,
      id,
      client_sync_id: existingSlot?.client_sync_id ?? entry.client_sync_id,
      version: existingSlot ? existingSlot.version + 1 : 1,
    };
    setData((prev) => ({
      ...prev,
      production: existingSlot
        ? prev.production.map((p) => (p.id === existingSlot.id ? nextEntry : p))
        : [...prev.production, nextEntry],
      orders:
        targetOrder && nextStatus
          ? prev.orders.map((o) => (o.id === targetOrder.id ? { ...o, status: nextStatus } : o))
          : prev.orders,
      auditLogs: appendAudit(
        prev,
        'hourly_production',
        id,
        existingSlot ? 'UPDATE_SLOT' : 'UPSERT_OFFLINE',
        existingSlot ? { good_qty: existingSlot.good_qty, npt_min: existingSlot.npt_min } : null,
        {
          line_id: entry.line_id,
          date: entry.date,
          good_qty: entry.good_qty,
          slot: entry.hour_slot,
          order_status_after: nextStatus,
        },
      ),
    }));
    return true;
  };

  const handleDeleteProduction = async (entryId: string) => {
    const target = data.production.find((p) => p.id === entryId);
    if (!target) return;
    const targetOrder = data.orders.find((o) => o.id === target.order_style_id);
    const remainingGoodQty = data.production
      .filter((p) => p.order_style_id === target.order_style_id && p.id !== entryId)
      .reduce((sum, p) => sum + p.good_qty, 0);
    const finishingTotal = sumOrderWipStageQty(target.order_style_id, 'FINISHING', data.wipLogs);
    if (finishingTotal > 0 && remainingGoodQty < finishingTotal) {
      alert(
        `Cannot delete sewing entry: remaining Sewing Output (${remainingGoodQty.toLocaleString()} pcs) would fall below logged Finishing (${finishingTotal.toLocaleString()} pcs).`,
      );
      return;
    }
    const nextStatus: OrderStyle['status'] | null = targetOrder
      ? deriveOrderStatus({
          orderQty: targetOrder.qty,
          totalGoodQty: remainingGoodQty,
          totalShippedQty: sumOrderShippedQty(targetOrder.id, data.wipLogs),
          plans: data.plans.filter((pl) => pl.order_style_id === targetOrder.id),
          hasOperations: data.operations.some((op) =>
            data.standards.some((st) => st.id === op.standard_id && st.order_style_id === targetOrder.id),
          ),
          hasApprovedStandard: data.standards.some(
            (st) => st.order_style_id === targetOrder.id && st.status === 'APPROVED',
          ),
          todayIso: TODAY_ISO,
        })
      : null;

    if (isSupabaseConfigured && supabase) {
      const { data: deleted, error } = await supabase
        .from('hourly_production')
        .delete()
        .eq('id', entryId)
        .select('id');
      if (error) {
        alert(error.message);
        return;
      }
      if (!deleted || deleted.length === 0) {
        alert(
          'Delete blocked by Supabase RLS policy. Run supabase/migrations/003_prod_delete_policy.sql in SQL Editor, or edit the entry qty to 0.',
        );
        return;
      }
      if (targetOrder && nextStatus && targetOrder.status !== nextStatus) {
        await syncOrderStatusInDb(targetOrder.id, nextStatus);
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      production: prev.production.filter((p) => p.id !== entryId),
      orders:
        targetOrder && nextStatus
          ? prev.orders.map((o) => (o.id === targetOrder.id ? { ...o, status: nextStatus } : o))
          : prev.orders,
      auditLogs: appendAudit(
        prev,
        'hourly_production',
        entryId,
        'DELETE',
        { line_id: target.line_id, date: target.date, slot: target.hour_slot, good_qty: target.good_qty },
        { order_status_after: nextStatus },
      ),
    }));
  };

  const handleSyncPending = async () => {
    const pendingEntries = data.production.filter((p) => p.sync_status === 'PENDING');
    if (!pendingEntries.length) return;

    if (isSupabaseConfigured && supabase) {
      let failed = 0;
      for (const entry of pendingEntries) {
        const nptReasonId = entry.npt_reason_name
          ? nptReasonIdByName[entry.npt_reason_name.toLowerCase()] ?? null
          : null;
        const normalizedActualHours =
          entry.actual_hours != null &&
          Number.isFinite(entry.actual_hours) &&
          entry.actual_hours > 0 &&
          entry.actual_hours <= 24
            ? Number(entry.actual_hours)
            : null;
        const baseRpcPayload = {
          p_client_sync_id: entry.client_sync_id,
          p_line_id: entry.line_id,
          p_order_style_id: entry.order_style_id,
          p_date: entry.date,
          p_hour_slot: entry.hour_slot,
          p_good_qty: entry.good_qty,
          p_operators: entry.operators,
          p_helpers: entry.helpers,
          p_npt_min: entry.npt_min,
          p_npt_reason_id: nptReasonId,
          p_remarks: entry.remarks,
          p_base_version: entry.version,
        };
        let { data: rpcRes, error } = await supabase.rpc('upsert_offline_production_log', {
          ...baseRpcPayload,
          p_actual_hours: normalizedActualHours,
        });
        let usedLegacyRpc = false;
        if (
          error &&
          (error.code === 'PGRST202' ||
            (error.message ?? '').toLowerCase().includes('p_actual_hours'))
        ) {
          usedLegacyRpc = true;
          const legacyRes = await supabase.rpc('upsert_offline_production_log', baseRpcPayload);
          rpcRes = legacyRes.data;
          error = legacyRes.error;
        }
        if (error) {
          failed++;
          setSyncError(`Pending sync error (${entry.hour_slot}): ${error.message}`);
        } else if (
          usedLegacyRpc &&
          normalizedActualHours != null &&
          rpcRes &&
          typeof rpcRes === 'object' &&
          'id' in rpcRes &&
          typeof (rpcRes as { id?: unknown }).id === 'string'
        ) {
          const { error: hrsErr } = await supabase
            .from('hourly_production')
            .update({ actual_hours: normalizedActualHours })
            .eq('id', (rpcRes as { id: string }).id);
          if (hrsErr) {
            const msg = (hrsErr.message ?? '').toLowerCase();
            if (hrsErr.code !== '42703' && hrsErr.code !== 'PGRST204' && !msg.includes('actual_hours')) {
              console.warn('Could not sync actual_hours:', hrsErr.message);
            }
          }
        }
      }
      if (failed === 0) {
        await loadFromSupabase(profile);
      }
      return;
    }

    setData((prev) => ({
      ...prev,
      production: prev.production.map((p) => (p.sync_status === 'PENDING' ? { ...p, sync_status: 'SYNCED' } : p)),
    }));
  };

  const handleAddQc = async (entry: Omit<QcInspection, 'id' | 'version'>, editEntryId?: string) => {
    const existing = editEntryId ? data.qc.find((q) => q.id === editEntryId) : undefined;
    if (entry.checked <= 0) {
      alert('QC inspection blocked: Checked Qty must be greater than 0.');
      return;
    }
    const isAllocatedToLine = data.plans.some(
      (p) => p.line_id === entry.line_id && p.order_style_id === entry.order_style_id,
    );
    if (!isAllocatedToLine) {
      const lineCode = data.lines.find((l) => l.id === entry.line_id)?.code ?? entry.line_id;
      const styleCode = data.orders.find((o) => o.id === entry.order_style_id)?.style_id ?? entry.order_style_id;
      alert(
        `QC inspection blocked: ${styleCode} is not allocated to Line ${lineCode}. Allocate this style in Line Loading Gantt first.`,
      );
      return;
    }
    const lineSewingOutput = data.production
      .filter((p) => p.line_id === entry.line_id && p.order_style_id === entry.order_style_id)
      .reduce((sum, p) => sum + p.good_qty, 0);
    if (lineSewingOutput <= 0) {
      const lineCode = data.lines.find((l) => l.id === entry.line_id)?.code ?? entry.line_id;
      const styleCode = data.orders.find((o) => o.id === entry.order_style_id)?.style_id ?? entry.order_style_id;
      alert(
        `QC inspection blocked: no sewing output recorded yet for ${styleCode} on Line ${lineCode}. Record sewing output in Floor Ops first.`,
      );
      return;
    }
    const alreadyCheckedExclSelf = data.qc
      .filter(
        (q) =>
          q.id !== existing?.id &&
          q.line_id === entry.line_id &&
          q.order_style_id === entry.order_style_id,
      )
      .reduce((sum, q) => sum + q.checked, 0);
    if (alreadyCheckedExclSelf + entry.checked > lineSewingOutput) {
      const avail = Math.max(0, lineSewingOutput - alreadyCheckedExclSelf);
      alert(
        `QC inspection blocked: cumulative Checked (${(alreadyCheckedExclSelf + entry.checked).toLocaleString()} pcs) would exceed cumulative Sewing Output (${lineSewingOutput.toLocaleString()} pcs). Max available to inspect: ${avail.toLocaleString()} pcs.`,
      );
      return;
    }

    if (isSupabaseConfigured && supabase) {
      let targetQcId: string | undefined;

      if (existing) {
        const { error: updErr } = await supabase
          .from('qc_inspections')
          .update({
            line_id: entry.line_id,
            order_style_id: entry.order_style_id,
            date: entry.date,
            hour_slot: entry.hour_slot,
            checked: entry.checked,
            pass_qty: entry.pass_qty,
            alter_qty: entry.alter_qty,
            reject_qty: entry.reject_qty,
            version: (existing.version ?? 1) + 1,
          })
          .eq('id', existing.id);
        if (updErr) {
          alert(updErr.message);
          return;
        }
        targetQcId = existing.id;
        await supabase.from('qc_defects').delete().eq('inspection_id', existing.id);
      } else {
        const { data: qcRow, error } = await supabase
          .from('qc_inspections')
          .insert({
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
          })
          .select('id')
          .single();
        if (error) {
          alert(error.message);
          return;
        }
        targetQcId = qcRow?.id as string | undefined;
      }

      if (targetQcId && Object.keys(entry.defects).length > 0) {
        const defectMap = { ...defectTypeIdByName };
        const rowsToInsert: Array<{ inspection_id: string; defect_type_id: string; qty: number }> = [];
        for (const [name, qtyVal] of Object.entries(entry.defects)) {
          if (qtyVal <= 0) continue;
          let typeId = defectMap[name.toLowerCase()];
          if (!typeId) {
            const { data: createdType } = await supabase
              .from('defect_types')
              .insert({ name })
              .select('id')
              .single();
            if (createdType?.id) {
              typeId = createdType.id as string;
              defectMap[name.toLowerCase()] = typeId;
            }
          }
          if (typeId) {
            rowsToInsert.push({ inspection_id: targetQcId, defect_type_id: typeId, qty: qtyVal });
          }
        }
        if (rowsToInsert.length > 0) {
          const { error: defErr } = await supabase.from('qc_defects').insert(rowsToInsert);
          if (defErr) {
            setSyncError(`QC defect rows notice: ${defErr.message}`);
          }
        }
      }
      await loadFromSupabase(profile);
      return;
    }

    if (existing) {
      const updated: QcInspection = {
        ...existing,
        ...entry,
        client_sync_id: existing.client_sync_id,
        id: existing.id,
        version: existing.version + 1,
      };
      setData((prev) => ({
        ...prev,
        qc: prev.qc.map((q) => (q.id === existing.id ? updated : q)),
        auditLogs: appendAudit(
          prev,
          'qc_inspections',
          existing.id,
          'UPDATE',
          { checked: existing.checked, pass: existing.pass_qty, alter: existing.alter_qty, reject: existing.reject_qty },
          { checked: entry.checked, pass: entry.pass_qty, alter: entry.alter_qty, reject: entry.reject_qty },
        ),
      }));
      return;
    }

    const id = `qc-${Date.now()}`;
    setData((prev) => ({
      ...prev,
      qc: [...prev.qc, { ...entry, id, version: 1 }],
      auditLogs: appendAudit(prev, 'qc_inspections', id, 'INSERT', null, {
        checked: entry.checked,
        pass: entry.pass_qty,
        defects: Object.values(entry.defects).reduce((a, b) => a + b, 0),
      }),
    }));
  };

  const handleDeleteQc = async (id: string) => {
    const old = data.qc.find((q) => q.id === id);
    if (!old) return;

    if (isSupabaseConfigured && supabase) {
      await supabase.from('qc_defects').delete().eq('inspection_id', id);
      const { data: deleted, error } = await supabase
        .from('qc_inspections')
        .delete()
        .eq('id', id)
        .select('id');
      if (error) {
        alert(error.message);
        return;
      }
      if (!deleted || deleted.length === 0) {
        alert('Delete blocked by RLS policy. Run supabase/migrations/004_qc_delete_policy.sql in Supabase SQL Editor to enable deleting QC inspections.');
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      qc: prev.qc.filter((q) => q.id !== id),
      auditLogs: appendAudit(
        prev,
        'qc_inspections',
        id,
        'DELETE',
        { checked: old.checked, pass: old.pass_qty, date: old.date, slot: old.hour_slot },
        null,
      ),
    }));
  };

  const handleSaveWipLog = async (entry: Omit<WipStageLog, 'id'>, editId?: string) => {
    const oldLog = editId ? data.wipLogs.find((l) => l.id === editId) : undefined;
    const sumStageExclSelf = (oid: string, stage: WipStageLog['stage']) =>
      data.wipLogs
        .filter((l) => l.id !== editId && l.order_style_id === oid && l.stage === stage)
        .reduce((s, l) => s + l.qty, 0);
    const sewingTotal = data.production
      .filter((p) => p.order_style_id === entry.order_style_id)
      .reduce((s, p) => s + p.good_qty, 0);

    const prevInputTotal = sumOrderWipStageQty(entry.order_style_id, 'INPUT', data.wipLogs);
    const prevFinishingTotal = sumOrderWipStageQty(entry.order_style_id, 'FINISHING', data.wipLogs);
    const qcRejectQty = data.qc
      .filter((q) => q.order_style_id === entry.order_style_id)
      .reduce((s, q) => s + q.reject_qty, 0);
    const wipCheck = validateWipStageSave({
      stage: entry.stage,
      qty: entry.qty,
      cutExclSelf: sumStageExclSelf(entry.order_style_id, 'CUTTING'),
      inputExclSelf: sumStageExclSelf(entry.order_style_id, 'INPUT'),
      prevInputTotal,
      sewingTotal,
      qcRejectQty,
      prevFinishingTotal,
      finishingExclSelf: sumStageExclSelf(entry.order_style_id, 'FINISHING'),
      packingExclSelf: sumStageExclSelf(entry.order_style_id, 'PACKING'),
      shipmentExclSelf: sumStageExclSelf(entry.order_style_id, 'SHIPMENT'),
    });
    if (!wipCheck.valid) {
      alert(wipCheck.error ?? 'WIP stage sequence violation.');
      return;
    }

    const computeOrderStatusAfterWip = (oid: string, nextLogs: WipStageLog[]): OrderStyle['status'] | null => {
      const ord = data.orders.find((o) => o.id === oid);
      if (!ord) return null;
      return deriveOrderStatus({
        orderQty: ord.qty,
        totalGoodQty: data.production
          .filter((p) => p.order_style_id === oid)
          .reduce((s, p) => s + p.good_qty, 0),
        totalShippedQty: sumOrderShippedQty(oid, nextLogs),
        plans: data.plans.filter((pl) => pl.order_style_id === oid),
        hasOperations: data.operations.some((op) =>
          data.standards.some((st) => st.id === op.standard_id && st.order_style_id === oid),
        ),
        hasApprovedStandard: data.standards.some((st) => st.order_style_id === oid && st.status === 'APPROVED'),
        todayIso: TODAY_ISO,
      });
    };

    const nextLogsPreview: WipStageLog[] = editId
      ? data.wipLogs.map((l) => (l.id === editId ? { ...entry, id: editId } : l))
      : [{ ...entry, id: 'preview' }, ...data.wipLogs];

    const shipmentAffectedOrderIds = new Set<string>();
    if (entry.stage === 'SHIPMENT') shipmentAffectedOrderIds.add(entry.order_style_id);
    if (oldLog?.stage === 'SHIPMENT') shipmentAffectedOrderIds.add(oldLog.order_style_id);

    if (isSupabaseConfigured && supabase) {
      if (wipTablesMissing) {
        alert('Please run supabase/migrations/005_wip_and_color_size.sql in Supabase SQL Editor first.');
        return;
      }
      if (editId) {
        const { error } = await supabase.from('wip_stage_logs').update(entry).eq('id', editId);
        if (error) {
          alert(error.message);
          return;
        }
      } else {
        const { error } = await supabase.from('wip_stage_logs').insert(entry);
        if (error) {
          alert(error.message);
          return;
        }
      }
      for (const oid of shipmentAffectedOrderIds) {
        const ord = data.orders.find((o) => o.id === oid);
        const nextSt = computeOrderStatusAfterWip(oid, nextLogsPreview);
        if (ord && nextSt && ord.status !== nextSt) {
          await syncOrderStatusInDb(oid, nextSt);
        }
      }
      await loadFromSupabase(profile);
      return;
    }

    if (editId) {
      setData((prev) => {
        const nextWip = prev.wipLogs.map((l) => (l.id === editId ? { ...entry, id: editId } : l));
        return {
          ...prev,
          wipLogs: nextWip,
          orders:
            shipmentAffectedOrderIds.size > 0
              ? prev.orders.map((o) => {
                  if (!shipmentAffectedOrderIds.has(o.id)) return o;
                  const nextSt = computeOrderStatusAfterWip(o.id, nextWip);
                  return nextSt ? { ...o, status: nextSt } : o;
                })
              : prev.orders,
          auditLogs: appendAudit(prev, 'wip_stage_logs', editId, 'UPDATE', oldLog ? { ...oldLog } : null, { ...entry }),
        };
      });
      return;
    }

    const id = `wip-${Date.now()}`;
    setData((prev) => {
      const nextWip = [{ ...entry, id }, ...prev.wipLogs];
      return {
        ...prev,
        wipLogs: nextWip,
        orders:
          shipmentAffectedOrderIds.size > 0
            ? prev.orders.map((o) => {
                if (!shipmentAffectedOrderIds.has(o.id)) return o;
                const nextSt = computeOrderStatusAfterWip(o.id, nextWip);
                return nextSt ? { ...o, status: nextSt } : o;
              })
            : prev.orders,
        auditLogs: appendAudit(prev, 'wip_stage_logs', id, 'INSERT', null, { ...entry }),
      };
    });
  };

  const handleDeleteWipLog = async (id: string) => {
    const old = data.wipLogs.find((l) => l.id === id);
    if (!old) return;

    const remainingLogs = data.wipLogs.filter((l) => l.id !== id);
    const sumRemaining = (stage: WipStageLog['stage']) =>
      remainingLogs
        .filter((l) => l.order_style_id === old.order_style_id && l.stage === stage)
        .reduce((s, l) => s + l.qty, 0);
    const sewingTotal = data.production
      .filter((p) => p.order_style_id === old.order_style_id)
      .reduce((s, p) => s + p.good_qty, 0);

    const qcRejectQty = data.qc
      .filter((q) => q.order_style_id === old.order_style_id)
      .reduce((s, q) => s + q.reject_qty, 0);

    const delError = validateWipStageDelete({
      cutAfterDelete: sumRemaining('CUTTING'),
      inputAfterDelete: sumRemaining('INPUT'),
      sewingTotal,
      qcRejectQty,
      finishingAfterDelete: sumRemaining('FINISHING'),
      packingAfterDelete: sumRemaining('PACKING'),
      shipmentAfterDelete: sumRemaining('SHIPMENT'),
      deletedStage: old.stage,
    });
    if (delError) {
      alert(delError);
      return;
    }

    const targetOrder =
      old.stage === 'SHIPMENT' ? data.orders.find((o) => o.id === old.order_style_id) : undefined;
    const nextStatusAfterDelete = targetOrder
      ? deriveOrderStatus({
          orderQty: targetOrder.qty,
          totalGoodQty: sewingTotal,
          totalShippedQty: sumRemaining('SHIPMENT'),
          plans: data.plans.filter((pl) => pl.order_style_id === targetOrder.id),
          hasOperations: data.operations.some((op) =>
            data.standards.some((st) => st.id === op.standard_id && st.order_style_id === targetOrder.id),
          ),
          hasApprovedStandard: data.standards.some(
            (st) => st.order_style_id === targetOrder.id && st.status === 'APPROVED',
          ),
          todayIso: TODAY_ISO,
        })
      : null;

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('wip_stage_logs').delete().eq('id', id);
      if (error) {
        alert(error.message);
        return;
      }
      if (targetOrder && nextStatusAfterDelete && targetOrder.status !== nextStatusAfterDelete) {
        await syncOrderStatusInDb(targetOrder.id, nextStatusAfterDelete);
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({
      ...prev,
      wipLogs: prev.wipLogs.filter((l) => l.id !== id),
      orders:
        targetOrder && nextStatusAfterDelete
          ? prev.orders.map((o) => (o.id === targetOrder.id ? { ...o, status: nextStatusAfterDelete } : o))
          : prev.orders,
      auditLogs: appendAudit(prev, 'wip_stage_logs', id, 'DELETE', { ...old }, null),
    }));
  };

  const handleSaveColorSize = async (row: Omit<PoColorSize, 'id'>) => {
    if (isSupabaseConfigured && supabase) {
      if (wipTablesMissing) {
        alert('Please run supabase/migrations/005_wip_and_color_size.sql in Supabase SQL Editor first.');
        return;
      }
      const { error } = await supabase
        .from('po_color_sizes')
        .upsert(row, { onConflict: 'order_style_id,color,size' });
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      const existing = prev.poColorSizes.find(
        (c) =>
          c.order_style_id === row.order_style_id &&
          c.color.toLowerCase() === row.color.toLowerCase() &&
          c.size.toLowerCase() === row.size.toLowerCase(),
      );
      if (existing) {
        return {
          ...prev,
          poColorSizes: prev.poColorSizes.map((c) => (c.id === existing.id ? { ...existing, qty: row.qty } : c)),
          auditLogs: appendAudit(prev, 'po_color_sizes', existing.id, 'UPDATE', { ...existing }, { ...row }),
        };
      }
      const id = `cs-${Date.now()}`;
      return {
        ...prev,
        poColorSizes: [...prev.poColorSizes, { ...row, id }],
        auditLogs: appendAudit(prev, 'po_color_sizes', id, 'INSERT', null, { ...row }),
      };
    });
  };

  const handleDeleteColorSize = async (id: string) => {
    const old = data.poColorSizes.find((c) => c.id === id);
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('po_color_sizes').delete().eq('id', id);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({
      ...prev,
      poColorSizes: prev.poColorSizes.filter((c) => c.id !== id),
      auditLogs: appendAudit(prev, 'po_color_sizes', id, 'DELETE', old ? { ...old } : null, null),
    }));
  };

  const handleSaveMachine = async (asset: Omit<MachineAsset, 'id'>, editId?: string) => {
    const existing = editId ? data.machinePool.find((m) => m.id === editId) : undefined;
    if (isSupabaseConfigured && supabase) {
      if (machineTableMissing) {
        alert('Please run supabase/migrations/006_machine_folder_pool.sql in Supabase SQL Editor first.');
        return;
      }
      if (existing) {
        const { error } = await supabase.from('machine_pool').update(asset).eq('id', existing.id);
        if (error) {
          alert(error.message);
          return;
        }
      } else {
        const { error } = await supabase.from('machine_pool').upsert(asset, { onConflict: 'code' });
        if (error) {
          alert(error.message);
          return;
        }
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      const target =
        existing ?? prev.machinePool.find((m) => m.code.toUpperCase() === asset.code.toUpperCase());
      if (target) {
        return {
          ...prev,
          machinePool: prev.machinePool.map((m) => (m.id === target.id ? { ...asset, id: target.id } : m)),
          auditLogs: appendAudit(prev, 'machine_pool', target.id, 'UPDATE', { ...target }, { ...asset }),
        };
      }
      const id = `mc-${Date.now()}`;
      return {
        ...prev,
        machinePool: [...prev.machinePool, { ...asset, id }],
        auditLogs: appendAudit(prev, 'machine_pool', id, 'INSERT', null, { ...asset }),
      };
    });
  };

  const handleDeleteMachine = async (id: string) => {
    const old = data.machinePool.find((m) => m.id === id);
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('machine_pool').delete().eq('id', id);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({
      ...prev,
      machinePool: prev.machinePool.filter((m) => m.id !== id),
      auditLogs: appendAudit(prev, 'machine_pool', id, 'DELETE', old ? { ...old } : null, null),
    }));
  };

  const handleImportOrders = async (rows: ParsedOrderImport[]) => {
    let inserted = 0;
    for (const row of rows) {
      const ok = await handleAddOrder(row.order, row.initialSmv, { skipReload: true });
      if (ok) inserted++;
    }
    if (inserted > 0 && isSupabaseConfigured && supabase) {
      await loadFromSupabase(profile);
    }
  };

  const handleImportOb = async (standardId: string, rows: ParsedObImport[], replaceExisting = false) => {
    if (isSupabaseConfigured && supabase) {
      if (replaceExisting) {
        const { error: delErr } = await supabase.from('ob_operations').delete().eq('standard_id', standardId);
        if (delErr) {
          alert(delErr.message);
          return;
        }
      }
      const existing = replaceExisting ? [] : data.operations.filter((o) => o.standard_id === standardId);
      let nextSeq = existing.reduce((m, o) => Math.max(m, o.seq), 0);
      const payloads = rows.map((r) => ({
        standard_id: standardId,
        seq: ++nextSeq,
        name: r.op.name,
        machine: r.op.machine,
        smv: r.op.smv,
        workers: r.op.workers,
        helpers: Math.max(0, Math.round(r.op.helpers ?? 0)),
        ironmen: Math.max(0, Math.round(r.op.ironmen ?? 0)),
        remarks: r.op.remarks ?? 'OK',
        is_critical: Boolean(r.op.is_critical),
      }));
      let { error } = await supabase.from('ob_operations').insert(payloads);
      if (isMissingColumnError(error)) {
        const withoutIron = payloads.map(({ ironmen: _ir, ...rest }) => rest);
        const retryNoIron = await supabase.from('ob_operations').insert(withoutIron);
        error = retryNoIron.error;
        if (isMissingColumnError(error)) {
          const withoutHelperRemarks = withoutIron.map(({ helpers: _h, remarks: _r, ...rest }) => rest);
          const retryCrit = await supabase.from('ob_operations').insert(withoutHelperRemarks);
          error = retryCrit.error;
          if (isMissingColumnError(error)) {
            const stripped = withoutHelperRemarks.map(({ is_critical: _ic, ...rest }) => rest);
            const retry = await supabase.from('ob_operations').insert(stripped);
            error = retry.error;
          }
        }
      }
      if (error) {
        const msg = error.message.includes('ob_operations_workers_check')
          ? 'Database still requires Op > 0. Run supabase/migrations/018_ob_allow_zero_operators.sql in Supabase SQL Editor to allow standalone H/P or Ironman rows (Op = 0).'
          : error.message;
        alert(msg);
        return;
      }
      const newSum = [...existing, ...rows.map((r) => r.op)].reduce((s, o) => s + o.smv, 0);
      const targetStd = data.standards.find((s) => s.id === standardId);
      const linkedOrd = targetStd ? data.orders.find((o) => o.id === targetStd.order_style_id) : null;
      const tierEff = peakPlanEffByTier(linkedOrd?.complexity, newSum);
      const nextCot = Math.round(lineFeedingTimeMinutes(newSum, false, cotCapMin));
      await supabase
        .from('ie_style_standards')
        .update({ smv: newSum, target_eff: tierEff, cot_min: nextCot, status: 'DRAFT', approved_by: null, approved_at: null })
        .eq('id', standardId);
      if (linkedOrd?.status === 'Open') {
        await syncOrderStatusInDb(linkedOrd.id, 'In Planning');
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      const existing = replaceExisting ? [] : prev.operations.filter((o) => o.standard_id === standardId);
      const otherOps = prev.operations.filter((o) => o.standard_id !== standardId);
      let nextSeq = existing.reduce((m, o) => Math.max(m, o.seq), 0);
      const added: ObOperation[] = rows.map((r, i) => ({
        ...r.op,
        id: `ob-imp-${Date.now()}-${i}`,
        standard_id: standardId,
        seq: ++nextSeq,
      }));
      const newSum = [...existing, ...added].reduce((s, o) => s + o.smv, 0);
      const targetStd = prev.standards.find((s) => s.id === standardId);
      const linkedOrd = targetStd ? prev.orders.find((o) => o.id === targetStd.order_style_id) : null;
      const tierEff = peakPlanEffByTier(linkedOrd?.complexity, newSum);
      const nextCot = Math.round(lineFeedingTimeMinutes(newSum, false, cotCapMin));
      return {
        ...prev,
        operations: [...otherOps, ...existing, ...added],
        standards: prev.standards.map((s) =>
          s.id === standardId
            ? { ...s, smv: newSum, target_eff: tierEff, cot_min: nextCot, status: 'DRAFT', approved_by: null, approved_at: null }
            : s,
        ),
        orders:
          linkedOrd?.status === 'Open'
            ? prev.orders.map((o) => (o.id === linkedOrd.id ? { ...o, status: 'In Planning' } : o))
            : prev.orders,
      };
    });
  };

  const handleImportColorSize = async (orderId: string, rows: ParsedColorSizeImport[]) => {
    if (isSupabaseConfigured && supabase) {
      if (wipTablesMissing) {
        alert('Please run supabase/migrations/005_wip_and_color_size.sql in Supabase SQL Editor first.');
        return;
      }
      const payload = rows.map((r) => ({
        order_style_id: orderId,
        color: r.color,
        size: r.size,
        qty: r.qty,
      }));
      const { error } = await supabase
        .from('po_color_sizes')
        .upsert(payload, { onConflict: 'order_style_id,color,size' });
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      let next = [...prev.poColorSizes];
      rows.forEach((r, idx) => {
        const match = next.find(
          (c) =>
            c.order_style_id === orderId &&
            c.color.toLowerCase() === r.color.toLowerCase() &&
            c.size.toLowerCase() === r.size.toLowerCase(),
        );
        if (match) {
          next = next.map((c) => (c.id === match.id ? { ...c, qty: r.qty } : c));
        } else {
          next.push({ id: `cs-imp-${Date.now()}-${idx}`, order_style_id: orderId, color: r.color, size: r.size, qty: r.qty });
        }
      });
      return { ...prev, poColorSizes: next };
    });
  };

  const handleImportMachines = async (rows: ParsedMachineImport[]) => {
    if (isSupabaseConfigured && supabase) {
      if (machineTableMissing) {
        alert('Please run supabase/migrations/006_machine_folder_pool.sql in Supabase SQL Editor first.');
        return;
      }
      const { error } = await supabase
        .from('machine_pool')
        .upsert(rows.map((r) => r.asset), { onConflict: 'code' });
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      let next = [...prev.machinePool];
      rows.forEach((r, idx) => {
        const match = next.find((m) => m.code.toUpperCase() === r.asset.code.toUpperCase());
        if (match) {
          next = next.map((m) => (m.id === match.id ? { ...r.asset, id: match.id } : m));
        } else {
          next.push({ ...r.asset, id: `mc-imp-${Date.now()}-${idx}` });
        }
      });
      return { ...prev, machinePool: next };
    });
  };

  const handleAddTa = async (item: Omit<TaMilestone, 'id'>) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('ta_milestones').insert(item);
      if (error && !isMissingColumnError(error) && error.code !== '42P01' && error.code !== 'PGRST205') {
        alert(error.message);
        return;
      }
      if (!error) {
        await loadFromSupabase(profile);
        return;
      }
    }
    setData((prev) => ({
      ...prev,
      taMilestones: [...prev.taMilestones, { ...item, id: `ta-${Date.now()}` }],
    }));
  };

  const handleToggleTaStatus = async (id: string) => {
    const current = data.taMilestones.find((m) => m.id === id);
    if (!current) return;
    const next = TA_CYCLE[(TA_CYCLE.indexOf(current.status) + 1) % TA_CYCLE.length];

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('ta_milestones').update({ status: next }).eq('id', id);
      if (!error) {
        await loadFromSupabase(profile);
        return;
      }
    }
    setData((prev) => ({
      ...prev,
      taMilestones: prev.taMilestones.map((m) => (m.id === id ? { ...m, status: next } : m)),
    }));
  };

  const handleDeleteTa = async (id: string) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('ta_milestones').delete().eq('id', id);
      if (!error) {
        await loadFromSupabase(profile);
        return;
      }
    }
    setData((prev) => ({
      ...prev,
      taMilestones: prev.taMilestones.filter((m) => m.id !== id),
    }));
  };

  const handleCycleRiskGate = async (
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
    const current = data.riskAnalysis.find((r) => r.id === id);
    if (!current) return;
    const next = GATE_CYCLE[(GATE_CYCLE.indexOf(current[field]) + 1) % GATE_CYCLE.length];

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('risk_analysis_items').update({ [field]: next }).eq('id', id);
      if (!error) {
        await loadFromSupabase(profile);
        return;
      }
    }
    setData((prev) => ({
      ...prev,
      riskAnalysis: prev.riskAnalysis.map((r) => (r.id === id ? { ...r, [field]: next } : r)),
    }));
  };

  const handleAddSample = async (item: Omit<SamplePlanItem, 'id'>) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('sample_plan_items').insert(item);
      if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
        alert(error.message);
        return;
      }
      if (!error) {
        await loadFromSupabase(profile);
        return;
      }
    }
    setData((prev) => ({
      ...prev,
      samplePlan: [{ ...item, id: `smp-${Date.now()}` }, ...prev.samplePlan],
    }));
  };

  const handleCycleSampleStatus = async (id: string) => {
    const current = data.samplePlan.find((s) => s.id === id);
    if (!current) return;
    const next = SAMPLE_CYCLE[(SAMPLE_CYCLE.indexOf(current.status) + 1) % SAMPLE_CYCLE.length];

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('sample_plan_items').update({ status: next }).eq('id', id);
      if (!error) {
        await loadFromSupabase(profile);
        return;
      }
    }
    setData((prev) => ({
      ...prev,
      samplePlan: prev.samplePlan.map((s) => (s.id === id ? { ...s, status: next } : s)),
    }));
  };

  const handleDeleteSample = async (id: string) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('sample_plan_items').delete().eq('id', id);
      if (!error) {
        await loadFromSupabase(profile);
        return;
      }
    }
    setData((prev) => ({
      ...prev,
      samplePlan: prev.samplePlan.filter((s) => s.id !== id),
    }));
  };

  const handleAddLine = async (line: Omit<SewingLine, 'id'>) => {
    const duplicate = data.lines.some((l) => l.code.trim().toUpperCase() === line.code.trim().toUpperCase());
    if (duplicate) {
      alert(`Line ${line.code.toUpperCase()} already exists.`);
      return;
    }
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

  const handleUpdateLine = async (
    lineId: string,
    updates: Partial<Pick<SewingLine, 'machines' | 'std_operators' | 'std_helpers' | 'active'>>,
  ) => {
    if (!isAdminRole(profile.role)) return;
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('sewing_lines').update(updates).eq('id', lineId);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => (l.id === lineId ? { ...l, ...updates } : l)),
    }));
  };

  const handleDeleteLine = async (lineId: string) => {
    if (!isAdminRole(profile.role)) return;
    const target = data.lines.find((l) => l.id === lineId);
    if (!target) return;
    const linkedPlans = data.plans.filter((p) => p.line_id === lineId).length;
    const linkedProd = data.production.filter((p) => p.line_id === lineId).length;
    const linkedQc = data.qc.filter((q) => q.line_id === lineId).length;
    if (linkedPlans > 0 || linkedProd > 0 || linkedQc > 0) {
      alert(
        `Cannot delete Line ${target.code} while ${linkedPlans} plan(s), ${linkedProd} production log(s), and ${linkedQc} QC log(s) reference it. Mark it Inactive instead, or remove linked records first.`,
      );
      return;
    }
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('sewing_lines').delete().eq('id', lineId);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({ ...prev, lines: prev.lines.filter((l) => l.id !== lineId) }));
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

  const handleToggleShiftActive = async (shiftId: string, active: boolean) => {
    if (!isAdminRole(profile.role)) return;
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('shifts').update({ active }).eq('id', shiftId);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({
      ...prev,
      shifts: prev.shifts.map((s) => (s.id === shiftId ? { ...s, active } : s)),
    }));
  };

  const handleDeleteShift = async (shiftId: string) => {
    if (!isAdminRole(profile.role)) return;
    const target = data.shifts.find((s) => s.id === shiftId);
    if (!target) return;
    const linkedPlans = data.plans.filter((p) => p.shift_id === shiftId).length;
    if (linkedPlans > 0) {
      alert(
        `Cannot delete shift "${target.name}" while ${linkedPlans} line loading plan(s) use it. Set it Inactive instead or remove linked plans first.`,
      );
      return;
    }
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('shifts').delete().eq('id', shiftId);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({ ...prev, shifts: prev.shifts.filter((s) => s.id !== shiftId) }));
  };

  const handleAddHoliday = async (date: string, name: string) => {
    if (data.holidays.some((h) => h.date === date)) {
      alert(`Holiday on ${date} already exists.`);
      return;
    }
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('holidays').insert({ date, name });
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({
      ...prev,
      holidays: [...prev.holidays, { id: `hol-${Date.now()}`, date, name }].sort((a, b) => a.date.localeCompare(b.date)),
    }));
  };

  const handleDeleteHoliday = async (id: string) => {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('holidays').delete().eq('id', id);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }
    setData((prev) => ({
      ...prev,
      holidays: prev.holidays.filter((h) => h.id !== id),
    }));
  };

  const handleUpdateUserProfile = async (
    targetUserId: string,
    updates: { role?: UserRole; active?: boolean },
  ) => {
    if (!isAdminRole(profile.role)) return;
    if (targetUserId === profile.user_id) {
      alert('You cannot modify your own role or deactivate your own account.');
      return;
    }
    const oldUser = data.profiles.find((p) => p.user_id === targetUserId);
    if (!isSuperAdminRole(profile.role)) {
      if (oldUser?.role === 'super_admin' || oldUser?.role === 'admin') {
        alert('Only the Owner (Super Admin) can modify Admin or Owner accounts.');
        return;
      }
      if (updates.role === 'super_admin' || updates.role === 'admin') {
        alert('Only the Owner (Super Admin) can promote users to Admin.');
        return;
      }
    }

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('user_id', targetUserId);
      if (error) {
        alert(error.message);
        return;
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.user_id === targetUserId ? { ...p, ...updates } : p,
      ),
      auditLogs: appendAudit(
        prev,
        'profiles',
        targetUserId,
        'UPDATE_USER',
        oldUser ? { role: oldUser.role, active: oldUser.active } : null,
        updates,
      ),
    }));
  };

  const handleToggleUserLine = async (
    targetUserId: string,
    lineId: string,
    assign: boolean,
  ) => {
    if (!isAdminRole(profile.role)) return;
    const targetUser = data.profiles.find((p) => p.user_id === targetUserId);
    if (!isSuperAdminRole(profile.role) && (targetUser?.role === 'super_admin' || targetUser?.role === 'admin')) {
      alert('Only the Owner (Super Admin) can change Admin or Owner line access.');
      return;
    }

    if (isSupabaseConfigured && supabase) {
      if (assign) {
        const { error } = await supabase
          .from('user_lines')
          .upsert({ user_id: targetUserId, line_id: lineId }, { onConflict: 'user_id,line_id' });
        if (error) {
          alert(error.message);
          return;
        }
      } else {
        const { error } = await supabase
          .from('user_lines')
          .delete()
          .eq('user_id', targetUserId)
          .eq('line_id', lineId);
        if (error) {
          alert(error.message);
          return;
        }
      }
      await loadFromSupabase(profile);
      return;
    }

    setData((prev) => {
      if (assign) {
        const exists = prev.userLines.some(
          (ul) => ul.user_id === targetUserId && ul.line_id === lineId,
        );
        if (exists) return prev;
        return {
          ...prev,
          userLines: [...prev.userLines, { id: `ul-${Date.now()}`, user_id: targetUserId, line_id: lineId }],
          auditLogs: appendAudit(prev, 'user_lines', targetUserId, 'ASSIGN_LINE', null, { line_id: lineId }),
        };
      }
      return {
        ...prev,
        userLines: prev.userLines.filter(
          (ul) => !(ul.user_id === targetUserId && ul.line_id === lineId),
        ),
        auditLogs: appendAudit(prev, 'user_lines', targetUserId, 'UNASSIGN_LINE', { line_id: lineId }, null),
      };
    });
  };

  const defaultImportTargetForRoute: ImportTargetType =
    route === 'machines' ? 'machines' : route === 'ie' ? 'ob' : route === 'wip' ? 'color_size' : 'orders';

  return (
    <Layout
      profile={profile}
      data={data}
      activeRoute={route}
      onNavigate={setRoute}
      onSignOut={handleSignOut}
      onOpenImport={() => setImportTarget(defaultImportTargetForRoute)}
    >
      {!factoryActive && isSuperAdminRole(profile.role) && (
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-900">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-red-600" />
            <span>
              Factory Access is currently <strong>PAUSED</strong> for all non-owner accounts. Only you (Owner) can access the system.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setRoute('master')}
            className="rounded-lg bg-red-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-red-700"
          >
            Manage License
          </button>
        </div>
      )}
      {syncError && (
        <div className="no-print mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          Supabase notice: {syncError}
        </div>
      )}
      {!initialDataLoaded ? (
        <div className="flex min-h-[320px] items-center justify-center rounded-2xl border border-slate-200 bg-white/90 p-8 shadow-sm">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-600">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
            Syncing live factory data from Supabase...
          </div>
        </div>
      ) : (
        <Suspense fallback={<PageLoader />}>
          {route === 'dashboard' && (
            <DashboardPage
              data={data}
              profile={profile}
              efficiencyBasis={efficiencyBasis}
              onNavigate={setRoute}
              onOpenImport={() => setImportTarget(defaultImportTargetForRoute)}
            />
          )}
          {route === 'orders' && (
            <OrdersPage
              data={data}
              role={profile.role}
              onAddOrder={handleAddOrder}
              onUpdateOrder={handleUpdateOrder}
              onUpdateOrderStatus={handleUpdateOrderStatus}
              onDeleteOrder={handleDeleteOrder}
              onQuickAssignLine={handleQuickAssignLine}
              onQuickOpenIe={handleQuickOpenIe}
              onOpenImport={() => setImportTarget('orders')}
              onNavigate={setRoute}
            />
          )}
          {route === 'capacity' && (
            <CapacityPage
              data={data}
              efficiencyBasis={efficiencyBasis}
              cotCapMin={cotCapMin}
              onAllocateOrder={handleQuickAssignLine}
            />
          )}
          {route === 'loading' && (
            <LineLoadingPage
              data={data}
              role={profile.role}
              efficiencyBasis={efficiencyBasis}
              cotCapMin={cotCapMin}
              onAddPlan={handleAddPlan}
              onUpdatePlan={handleUpdatePlan}
              onDeletePlan={handleDeletePlan}
              preselectedOrderId={pendingAssignOrderId}
              onClearPreselect={() => setPendingAssignOrderId(null)}
            />
          )}
          {route === 'ie' && (
            <IeStandardsPage
              data={data}
              role={profile.role}
              efficiencyBasis={efficiencyBasis}
              cotCapMin={cotCapMin}
              onAddOp={handleAddOp}
              onUpdateOp={handleUpdateOp}
              onDeleteOp={handleDeleteOp}
              onToggleCriticalOp={handleToggleCriticalOp}
              onApproveStd={handleApproveStd}
              onSaveQuickSmv={handleSaveQuickSmv}
              onImportOb={handleImportOb}
              preselectedOrderId={pendingIeOrderId}
              onClearPreselect={() => setPendingIeOrderId(null)}
            />
          )}
          {route === 'sops' && (
            <PlanningSopsPage
              data={data}
              role={profile.role}
              onAddTa={handleAddTa}
              onToggleTaStatus={handleToggleTaStatus}
              onDeleteTa={handleDeleteTa}
              onCycleRiskGate={handleCycleRiskGate}
              onAddSample={handleAddSample}
              onCycleSampleStatus={handleCycleSampleStatus}
              onDeleteSample={handleDeleteSample}
            />
          )}
          {route === 'floor' && (
            <FloorOpsPage
              data={data}
              role={profile.role}
              efficiencyBasis={efficiencyBasis}
              onAddProduction={handleAddProduction}
              onDeleteProduction={handleDeleteProduction}
              onSyncPending={handleSyncPending}
              onRefreshLive={isSupabaseConfigured ? handleRefreshLive : undefined}
            />
          )}
          {route === 'andon' && (
            <AndonBoardPage
              data={data}
              efficiencyBasis={efficiencyBasis}
              onNavigate={setRoute}
              onRefreshLive={isSupabaseConfigured ? handleRefreshLive : undefined}
            />
          )}
          {route === 'catchup' && (
            <PlanVsActualPage
              data={data}
              efficiencyBasis={efficiencyBasis}
              onNavigate={setRoute}
            />
          )}
          {route === 'wip' && (
            <WipPipelinePage
              data={data}
              role={profile.role}
              wipTablesMissing={isSupabaseConfigured && wipTablesMissing}
              onSaveWipLog={handleSaveWipLog}
              onDeleteWipLog={handleDeleteWipLog}
              onSaveColorSize={handleSaveColorSize}
              onDeleteColorSize={handleDeleteColorSize}
            />
          )}
          {route === 'machines' && (
            <MachinePoolPage
              data={data}
              role={profile.role}
              machineTableMissing={isSupabaseConfigured && machineTableMissing}
              onSaveMachine={handleSaveMachine}
              onDeleteMachine={handleDeleteMachine}
              onOpenImport={() => setImportTarget('machines')}
            />
          )}
          {route === 'quality' && (
            <QualityPage
              data={data}
              role={profile.role}
              onAddQc={handleAddQc}
              onDeleteQc={handleDeleteQc}
            />
          )}
          {route === 'reports' && <ReportsPage data={data} efficiencyBasis={efficiencyBasis} />}
          {route === 'master' && (
            <MasterDataPage
              data={data}
              role={profile.role}
              currentUserId={profile.user_id}
              efficiencyBasis={efficiencyBasis}
              cotCapMin={cotCapMin}
              factoryActive={factoryActive}
              suspendedReason={suspendedReason}
              onUpdateFactorySettings={handleUpdateFactorySettings}
              onUpdateFactoryLicense={handleUpdateFactoryLicense}
              onAddLine={handleAddLine}
              onUpdateLine={handleUpdateLine}
              onDeleteLine={handleDeleteLine}
              onAddShift={handleAddShift}
              onToggleShiftActive={handleToggleShiftActive}
              onDeleteShift={handleDeleteShift}
              onAddHoliday={handleAddHoliday}
              onDeleteHoliday={handleDeleteHoliday}
              onUpdateUserProfile={handleUpdateUserProfile}
              onToggleUserLine={handleToggleUserLine}
              onRefreshUsers={isSupabaseConfigured ? handleRefreshLive : undefined}
            />
          )}
          {route === 'audit' && <AuditLogPage data={data} role={profile.role} />}

          {importTarget && (
            <ExcelImportModal
              data={data}
              initialTarget={importTarget}
              onClose={() => setImportTarget(null)}
              onImportOrders={handleImportOrders}
              onImportOb={handleImportOb}
              onImportColorSize={handleImportColorSize}
              onImportMachines={handleImportMachines}
            />
          )}
        </Suspense>
      )}
    </Layout>
  );
}
