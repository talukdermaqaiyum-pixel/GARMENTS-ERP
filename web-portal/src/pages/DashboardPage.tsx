import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  BarChart2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Factory,
  Layers,
  Plus,
  ShieldCheck,
  ShoppingCart,
  Target,
  Upload,
  Users,
} from 'lucide-react';
import type { ErpDataset, Profile, WebRoute } from '../types/erp';
import {
  addDaysIso,
  calculateRampUp,
  capacityStatus,
  capacityUtilizationPct,
  dhuPct,
  directManpower,
  earnedMinutes,
  entryWorkingHours,
  fmtInt,
  fmtPct,
  grossAvailableMinutes,
  grossEfficiencyPct,
  isFullDaySlot,
  isWorkingDayIso,
  netAvailableMinutes,
  netEfficiencyPct,
  nptPct,
  planCapacityBeforeExFactoryMin,
  requiredMinutes,
  standardPeakPlanEffPct,
  standardPlanningLadder,
} from '../lib/ieFormulas';
import { isSupabaseConfigured, supabaseConfigDiagnostic } from '../lib/supabaseClient';
import { TODAY_ISO } from '../data/seedData';

interface Props {
  data: ErpDataset;
  profile: Profile;
  onNavigate?: (route: WebRoute) => void;
  onOpenImport?: () => void;
}

/** Decorative translucent industrial sewing machine + thread spool banner art for top-right hero header */
const HeroSewingArt: React.FC = () => (
  <svg
    viewBox="0 0 380 120"
    fill="none"
    className="pointer-events-none absolute right-0 top-0 hidden h-full w-[380px] select-none md:block"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="heroWaveGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#14B8A6" stopOpacity="0.22" />
        <stop offset="55%" stopColor="#38BDF8" stopOpacity="0.16" />
        <stop offset="100%" stopColor="#6366F1" stopOpacity="0.08" />
      </linearGradient>
      <linearGradient id="heroMachineGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#0D8A8C" stopOpacity="0.28" />
        <stop offset="100%" stopColor="#1E3A5F" stopOpacity="0.22" />
      </linearGradient>
    </defs>
    {/* Soft sweeping translucent ribbon backdrop */}
    <path
      d="M55 120C82 62 126 20 198 12C258 5 322 14 380 0V120H55Z"
      fill="url(#heroWaveGrad)"
    />
    <path
      d="M110 120C140 72 195 36 270 30C315 26 352 34 380 24V120H110Z"
      fill="#0D8A8C"
      fillOpacity="0.07"
    />
    {/* Thread spools */}
    <g opacity="0.55">
      <rect x="206" y="42" width="16" height="44" rx="4" fill="#38BDF8" fillOpacity="0.35" stroke="#0D8A8C" strokeOpacity="0.4" />
      <rect x="202" y="38" width="24" height="5" rx="2" fill="#0D8A8C" fillOpacity="0.35" />
      <rect x="202" y="85" width="24" height="5" rx="2" fill="#0D8A8C" fillOpacity="0.35" />
      <rect x="234" y="54" width="14" height="34" rx="3" fill="#0D8A8C" fillOpacity="0.28" stroke="#0D8A8C" strokeOpacity="0.35" />
      <rect x="231" y="51" width="20" height="4" rx="2" fill="#0E7490" fillOpacity="0.35" />
      <rect x="231" y="87" width="20" height="4" rx="2" fill="#0E7490" fillOpacity="0.35" />
    </g>
    {/* Industrial Sewing Machine silhouette */}
    <g opacity="0.72">
      <rect x="256" y="96" width="114" height="14" rx="5" fill="url(#heroMachineGrad)" />
      <path
        d="M276 96V64C276 58 281 54 287 54H324V44C324 36 330 30 338 30H352C360 30 366 36 366 44V96H342V68H298V96H276Z"
        fill="url(#heroMachineGrad)"
        stroke="#0D8A8C"
        strokeOpacity="0.35"
        strokeWidth="1.5"
      />
      <rect x="285" y="68" width="4" height="18" rx="2" fill="#0F4C5C" fillOpacity="0.45" />
      <circle cx="348" cy="48" r="7" fill="#FFFFFF" fillOpacity="0.6" stroke="#0D8A8C" strokeOpacity="0.45" strokeWidth="2" />
      <circle cx="348" cy="48" r="2.5" fill="#0D8A8C" fillOpacity="0.55" />
      <path d="M214 38C234 22 266 26 287 52" stroke="#0D8A8C" strokeOpacity="0.35" strokeWidth="1.3" strokeDasharray="3 3" />
    </g>
  </svg>
);

export const DashboardPage: React.FC<Props> = ({ data, profile, onNavigate, onOpenImport }) => {
  const [floorFilter, setFloorFilter] = useState('ALL');
  const [daysWindow, setDaysWindow] = useState<6 | 10 | 14>(6);

  const canImport = profile.role === 'admin' || profile.role === 'planner' || profile.role === 'ie';

  const filteredLines = useMemo(
    () => data.lines.filter((l) => floorFilter === 'ALL' || l.floor_id === floorFilter),
    [data.lines, floorFilter],
  );
  const lineIds = useMemo(() => new Set(filteredLines.map((l) => l.id)), [filteredLines]);

  const todayProd = useMemo(
    () => data.production.filter((p) => p.date === TODAY_ISO && lineIds.has(p.line_id)),
    [data.production, lineIds],
  );
  const todayQc = useMemo(
    () => data.qc.filter((q) => q.date === TODAY_ISO && lineIds.has(q.line_id)),
    [data.qc, lineIds],
  );

  const getSmv = (orderId: string) =>
    data.standards.find((s) => s.order_style_id === orderId)?.smv ?? 18;
  const getShiftHours = (lineId: string, orderId: string) => {
    const plan = data.plans.find((p) => p.line_id === lineId && p.order_style_id === orderId);
    return plan ? (data.shifts.find((sh) => sh.id === plan.shift_id)?.net_hours ?? 10) : 10;
  };

  const holidaySet = useMemo(() => new Set(data.holidays.map((h) => h.date)), [data.holidays]);

  const activePlans = useMemo(
    () => data.plans.filter((p) => lineIds.has(p.line_id)),
    [data.plans, lineIds],
  );

  const floorOrders = useMemo(() => {
    if (floorFilter === 'ALL') return data.orders;
    const assignedOrderIds = new Set(activePlans.map((p) => p.order_style_id));
    return data.orders.filter((o) => assignedOrderIds.has(o.id));
  }, [data.orders, activePlans, floorFilter]);

  const floorOrderIds = useMemo(() => new Set(floorOrders.map((o) => o.id)), [floorOrders]);

  const totals = useMemo(() => {
    const good = todayProd.reduce((s, e) => s + e.good_qty, 0);
    const earned = todayProd.reduce((s, e) => s + earnedMinutes(e.good_qty, getSmv(e.order_style_id)), 0);
    const gross = todayProd.reduce(
      (s, e) =>
        s +
        grossAvailableMinutes(
          directManpower(e.operators, e.helpers),
          entryWorkingHours(e.hour_slot, getShiftHours(e.line_id, e.order_style_id)),
        ),
      0,
    );
    const dailyCount = todayProd.filter((e) => isFullDaySlot(e.hour_slot)).length;
    const hourlyCount = todayProd.length - dailyCount;
    const npt = todayProd.reduce((s, e) => s + e.npt_min, 0);
    const net = netAvailableMinutes(gross, npt);
    const checked = todayQc.reduce((s, q) => s + q.checked, 0);
    const defects = todayQc.reduce(
      (s, q) => s + Object.values(q.defects).reduce((a, b) => a + b, 0),
      0,
    );

    let totalReqMin = 0;
    let totalCapMin = 0;
    activePlans.forEach((p) => {
      const line = data.lines.find((l) => l.id === p.line_id);
      const shift = data.shifts.find((sh) => sh.id === p.shift_id);
      const ord = data.orders.find((o) => o.id === p.order_style_id);
      if (!line || !shift || !ord) return;
      const smv = getSmv(p.order_style_id);
      const req = requiredMinutes(p.qty, smv);
      const ladder = standardPlanningLadder(smv, Boolean(p.is_repeat_style));
      const cap = planCapacityBeforeExFactoryMin({
        startDate: p.start_date,
        exFactory: ord.ex_factory,
        manpower: directManpower(line.std_operators, line.std_helpers),
        workingHours: shift.net_hours,
        targetEffPct: standardPeakPlanEffPct(smv),
        learningCurve: ladder,
        holidays: holidaySet,
      });
      totalReqMin += req;
      totalCapMin += cap > 0 ? cap : (p.utilization_pct > 0 ? req / (p.utilization_pct / 100) : 0);
    });
    const avgUtil = capacityUtilizationPct(totalReqMin, totalCapMin);

    return {
      good,
      dailyCount,
      hourlyCount,
      grossEff: grossEfficiencyPct(earned, gross),
      netEff: netEfficiencyPct(earned, net),
      nptPctVal: nptPct(npt, gross),
      dhu: dhuPct(defects, checked),
      defects,
      checked,
      avgUtil,
      latePlans: activePlans.filter((p) => {
        const ord = data.orders.find((o) => o.id === p.order_style_id);
        return ord && p.projected_end > ord.ex_factory;
      }),
      overbookedPlans: activePlans.filter((p) => p.utilization_pct > 100),
    };
  }, [todayProd, todayQc, activePlans, data.lines, data.shifts, data.orders, data.plans, data.standards, holidaySet]);

  const trendData = useMemo(() => {
    const workingDates: string[] = [];
    let cursor = TODAY_ISO;
    let guard = 0;
    while (workingDates.length < daysWindow && guard < 45) {
      if (isWorkingDayIso(cursor, holidaySet)) workingDates.unshift(cursor);
      cursor = addDaysIso(cursor, -1);
      guard++;
    }

    const targetByDate: Record<string, number> = {};
    activePlans.forEach((p) => {
      const line = data.lines.find((l) => l.id === p.line_id);
      const shift = data.shifts.find((sh) => sh.id === p.shift_id);
      if (!line || !shift) return;
      const smv = getSmv(p.order_style_id);
      const ramp = calculateRampUp({
        orderQty: p.qty,
        manpower: directManpower(line.std_operators, line.std_helpers),
        workingHours: shift.net_hours,
        targetEffPct: standardPeakPlanEffPct(smv),
        smvMin: smv,
        learningCurve: standardPlanningLadder(smv, Boolean(p.is_repeat_style)),
        startDate: p.start_date,
        holidays: holidaySet,
      });
      ramp.schedule.forEach((row) => {
        targetByDate[row.date] = (targetByDate[row.date] ?? 0) + row.plannedPcs;
      });
    });

    const actualByDate: Record<string, number> = {};
    data.production
      .filter((pr) => lineIds.has(pr.line_id))
      .forEach((pr) => {
        actualByDate[pr.date] = (actualByDate[pr.date] ?? 0) + pr.good_qty;
      });

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return workingDates.map((iso) => {
      const label =
        iso === TODAY_ISO
          ? 'Today'
          : `${dayNames[new Date(`${iso}T12:00:00Z`).getUTCDay()]} ${iso.slice(8)}`;
      return {
        day: label,
        actual: actualByDate[iso] ?? 0,
        target: targetByDate[iso] ?? 0,
      };
    });
  }, [activePlans, data.lines, data.shifts, data.production, lineIds, holidaySet, daysWindow]);

  const capLevel = capacityStatus(totals.avgUtil);
  const draftCount = data.standards.filter(
    (s) => s.status === 'DRAFT' && (floorFilter === 'ALL' || floorOrderIds.has(s.order_style_id)),
  ).length;
  const riskAlerts = data.riskAnalysis.filter(
    (r) =>
      lineIds.has(r.line_id) &&
      (r.pattern_status === 'RISK' ||
        r.sample_status === 'RISK' ||
        r.fabrics_status === 'RISK' ||
        r.accessories_status === 'RISK' ||
        r.machines_folders_status === 'RISK' ||
        r.special_ops_status === 'RISK' ||
        r.emb_print_status === 'RISK'),
  ).length;

  const linePerfRows = useMemo(() => {
    return filteredLines.slice(0, 6).map((line) => {
      const lineLogs = todayProd.filter((p) => p.line_id === line.id);
      const pcs = lineLogs.reduce((s, e) => s + e.good_qty, 0);
      const earned = lineLogs.reduce((s, e) => s + earnedMinutes(e.good_qty, getSmv(e.order_style_id)), 0);
      const gross = lineLogs.reduce(
        (s, e) =>
          s +
          grossAvailableMinutes(
            directManpower(e.operators, e.helpers),
            entryWorkingHours(e.hour_slot, getShiftHours(e.line_id, e.order_style_id)),
          ),
        0,
      );
      const npt = lineLogs.reduce((s, e) => s + e.npt_min, 0);
      const net = netAvailableMinutes(gross, npt);
      const eff = netEfficiencyPct(earned, net);
      const totalM = directManpower(line.std_operators, line.std_helpers);
      return { line, pcs, eff, totalM };
    });
  }, [filteredLines, todayProd, data.standards, data.plans, data.shifts]);

  const sortedSnapshot = useMemo(() => {
    return [...floorOrders]
      .sort((a, b) => {
        if (a.status === 'Completed' && b.status !== 'Completed') return 1;
        if (b.status === 'Completed' && a.status !== 'Completed') return -1;
        return a.ex_factory.localeCompare(b.ex_factory);
      })
      .slice(0, 5);
  }, [floorOrders]);

  const totalAlerts =
    totals.overbookedPlans.length +
    totals.latePlans.length +
    (riskAlerts > 0 ? 1 : 0) +
    (draftCount > 0 ? 1 : 0);

  const renderOrderStatusPill = (status: string) => {
    const styles: Record<string, { bg: string; dot: string; text: string }> = {
      'In Planning': { bg: 'bg-amber-50 border-amber-200/80', dot: 'bg-amber-500', text: 'text-amber-700' },
      Running: { bg: 'bg-emerald-50 border-emerald-200/80', dot: 'bg-emerald-500', text: 'text-emerald-700' },
      Planned: { bg: 'bg-blue-50 border-blue-200/80', dot: 'bg-blue-500', text: 'text-blue-700' },
      Completed: { bg: 'bg-teal-50 border-teal-200/80', dot: 'bg-teal-500', text: 'text-teal-700' },
      Open: { bg: 'bg-slate-100 border-slate-200/90', dot: 'bg-slate-400', text: 'text-slate-600' },
    };
    const st = styles[status] ?? styles.Open;
    return (
      <span
        className={`inline-flex min-w-[92px] items-center justify-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${st.bg} ${st.text}`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />
        {status}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Hero Header Band with Decorative Sewing Banner & Action Controls */}
      <div className="relative overflow-hidden rounded-2xl px-1 pb-1 pt-1">
        <HeroSewingArt />

        {/* Top Row: Eyebrow + Title + Subtitle on Left; Import + Live + Role pills on Right */}
        <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold uppercase tracking-[0.11em] text-[#0D8A8C]">
              MANAGEMENT OVERVIEW
            </div>
            <h2 className="mt-0.5 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[28px]">
              Factory Performance Dashboard
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Helper-inclusive manpower (M = operators + helpers) · Peak Plan Eff% (65/55/50) · Net efficiency ≥ Gross when NPT &gt; 0.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canImport && onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-teal-200/90 bg-white/95 px-3.5 text-xs font-bold text-teal-800 shadow-xs transition hover:bg-teal-50"
              >
                <Upload className="h-3.5 w-3.5 text-[#0D8A8C]" />
                Import Excel/CSV
              </button>
            )}

            <div
              title={isSupabaseConfigured ? 'Connected to live Supabase PostgreSQL' : (supabaseConfigDiagnostic ?? 'Demo Mode')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold shadow-xs ${
                isSupabaseConfigured
                  ? 'border-emerald-200 bg-emerald-50/95 text-emerald-700'
                  : 'border-amber-200 bg-amber-50/95 text-amber-800'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${isSupabaseConfigured ? 'bg-emerald-500' : 'bg-amber-500'}`}
              />
              {isSupabaseConfigured ? 'Supabase Live' : 'Demo Mode'}
            </div>

            <button
              type="button"
              onClick={() => onNavigate?.('master')}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-indigo-200/90 bg-[#EEF3FF]/95 px-3.5 text-xs font-bold text-[#3555C8] shadow-xs transition hover:bg-indigo-100/80"
            >
              Role: {profile.role.toUpperCase()}
            </button>
          </div>
        </div>

        {/* Second Row: Filter Pills & Action Buttons */}
        <div className="relative z-10 mt-4 flex flex-wrap items-center gap-2.5">
          <select
            value={floorFilter}
            onChange={(e) => setFloorFilter(e.target.value)}
            aria-label="Filter by floor"
            className="h-10 rounded-xl border border-slate-200/90 bg-white px-3.5 pr-8 text-xs font-semibold text-slate-800 shadow-xs focus:border-teal-600 focus:outline-none"
          >
            <option value="ALL">All Floors</option>
            {data.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <div className="relative inline-flex items-center">
            <Calendar className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-500" />
            <select
              value={daysWindow}
              onChange={(e) => setDaysWindow(Number(e.target.value) as 6 | 10 | 14)}
              aria-label="Working days window"
              className="h-10 rounded-xl border border-slate-200/90 bg-white pl-8 pr-7 text-xs font-semibold text-slate-800 shadow-xs focus:border-teal-600 focus:outline-none"
            >
              <option value={6}>Last 6 Working Days</option>
              <option value={10}>Last 10 Working Days</option>
              <option value={14}>Last 14 Working Days</option>
            </select>
          </div>

          {onNavigate && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('orders')}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0D8A8C] px-4 text-xs font-bold text-white shadow-sm shadow-teal-900/15 transition hover:bg-[#0A7072]"
              >
                <Plus className="h-4 w-4" /> New Order
              </button>

              <button
                type="button"
                onClick={() => onNavigate('loading')}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-4 text-xs font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50"
              >
                <Calendar className="h-3.5 w-3.5 text-slate-600" /> Line Gantt
              </button>

              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-4 text-xs font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50"
              >
                <BarChart2 className="h-3.5 w-3.5 text-slate-600" /> Reports
              </button>
            </>
          )}
        </div>
      </div>

      {/* 4 Pastel Gradient KPI Cards with Decorative Mini Sparklines */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Good Output Today */}
        <button
          type="button"
          onClick={() => onNavigate?.('floor')}
          className="mes-card group relative overflow-hidden rounded-2xl border border-teal-100/90 bg-gradient-to-br from-[#E2F6F6] via-[#F2FBFB] to-white p-5 text-left transition hover:-translate-y-0.5 hover:border-teal-300"
        >
          {/* Decorative ascending mini bars */}
          <svg
            viewBox="0 0 64 46"
            className="pointer-events-none absolute bottom-3 right-3.5 h-11 w-16 opacity-60"
            aria-hidden="true"
          >
            <rect x="4" y="28" width="9" height="16" rx="2.5" fill="#99DFDD" />
            <rect x="18" y="20" width="9" height="24" rx="2.5" fill="#81D4D2" />
            <rect x="32" y="12" width="9" height="32" rx="2.5" fill="#63C7C5" />
            <rect x="46" y="4" width="9" height="40" rx="2.5" fill="#3FB8B5" />
          </svg>

          <div className="relative z-10 flex items-start gap-3.5">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#C3EFEF] text-[#0D8A8C]">
              <Factory className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-700">Good Output Today</div>
              <div className="tnum mt-1 text-[28px] font-extrabold leading-tight text-slate-900">
                {fmtInt(totals.good)} pcs
              </div>
              <div className="mt-1.5 text-[11px] font-medium text-slate-500">
                {totals.dailyCount > 0
                  ? `${totals.dailyCount} daily · ${totals.hourlyCount} hourly slots`
                  : `${todayProd.length} logged hour slots`}
              </div>
            </div>
          </div>
        </button>

        {/* KPI 2: Net / Gross Efficiency */}
        <button
          type="button"
          onClick={() => onNavigate?.('floor')}
          className="mes-card group relative overflow-hidden rounded-2xl border border-amber-100/90 bg-gradient-to-br from-[#FEF5E2] via-[#FFFBF0] to-white p-5 text-left transition hover:-translate-y-0.5 hover:border-amber-300"
        >
          {/* Decorative warm amber wave sparkline */}
          <svg
            viewBox="0 0 80 44"
            className="pointer-events-none absolute bottom-3 right-3 h-11 w-20 opacity-65"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="kpiAmberFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path
              d="M2 34 C16 28, 22 18, 34 22 C46 26, 56 10, 76 12 L76 42 L2 42 Z"
              fill="url(#kpiAmberFill)"
            />
            <path
              d="M2 34 C16 28, 22 18, 34 22 C46 26, 56 10, 76 12"
              fill="none"
              stroke="#F59E0B"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>

          <div className="relative z-10 flex items-start gap-3.5">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#FCE6B9] text-[#B45309]">
              <Target className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-700">Net / Gross Efficiency</div>
              <div className="tnum mt-1 text-[28px] font-extrabold leading-tight text-slate-900">
                {fmtPct(totals.netEff)}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    totals.netEff >= 65
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {totals.netEff >= 65 ? '● On Target' : '▲ Watch'}
                </span>
                <span className="tnum text-[11px] font-medium text-slate-500">
                  Gross {fmtPct(totals.grossEff)} · NPT {fmtPct(totals.nptPctVal)}
                </span>
              </div>
            </div>
          </div>
        </button>

        {/* KPI 3: Quality (DHU %) */}
        <button
          type="button"
          onClick={() => onNavigate?.('quality')}
          className="mes-card group relative overflow-hidden rounded-2xl border border-emerald-100/90 bg-gradient-to-br from-[#E5F7ED] via-[#F3FCF7] to-white p-5 text-left transition hover:-translate-y-0.5 hover:border-emerald-300"
        >
          {/* Decorative green wave sparkline */}
          <svg
            viewBox="0 0 80 44"
            className="pointer-events-none absolute bottom-3 right-3 h-11 w-20 opacity-65"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="kpiGreenFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity="0.4" />
                <stop offset="100%" stopColor="#10B981" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path
              d="M2 34 C16 32, 28 24, 42 20 C54 17, 64 12, 76 16 L76 42 L2 42 Z"
              fill="url(#kpiGreenFill)"
            />
            <path
              d="M2 34 C16 32, 28 24, 42 20 C54 17, 64 12, 76 16"
              fill="none"
              stroke="#10B981"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>

          <div className="relative z-10 flex items-start gap-3.5">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#C6F0D8] text-[#15803D]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-700">Quality (DHU %)</div>
              <div className="tnum mt-1 text-[28px] font-extrabold leading-tight text-slate-900">
                {fmtPct(totals.dhu, 2)}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    totals.dhu <= 5
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-red-100 text-red-700'
                  }`}
                >
                  {totals.dhu <= 5 ? '● Good' : '▲ Alert'}
                </span>
                <span className="tnum text-[11px] font-medium text-slate-500">
                  {totals.defects} defects / {totals.checked} checked
                </span>
              </div>
            </div>
          </div>
        </button>

        {/* KPI 4: Capacity Utilization */}
        <button
          type="button"
          onClick={() => onNavigate?.('capacity')}
          className="mes-card group relative overflow-hidden rounded-2xl border border-indigo-100/90 bg-gradient-to-br from-[#EFEAFE] via-[#F7F5FF] to-white p-5 text-left transition hover:-translate-y-0.5 hover:border-indigo-300"
        >
          {/* Decorative ascending lavender mini bars */}
          <svg
            viewBox="0 0 64 46"
            className="pointer-events-none absolute bottom-3 right-3.5 h-11 w-16 opacity-65"
            aria-hidden="true"
          >
            <rect x="4" y="30" width="9" height="14" rx="2.5" fill="#DDD6FE" />
            <rect x="18" y="22" width="9" height="22" rx="2.5" fill="#C4B5FD" />
            <rect x="32" y="14" width="9" height="30" rx="2.5" fill="#A78BFA" />
            <rect x="46" y="6" width="9" height="38" rx="2.5" fill="#8B5CF6" />
          </svg>

          <div className="relative z-10 flex items-start gap-3.5">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#DDD6FE] text-[#5B21B6]">
              <Layers className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-slate-700">Capacity Utilization</div>
              <div className="tnum mt-1 text-[28px] font-extrabold leading-tight text-slate-900">
                {fmtPct(totals.avgUtil)}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    capLevel === 'OVERBOOKED'
                      ? 'bg-red-100 text-red-700'
                      : capLevel === 'HIGH'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  ● {capLevel === 'OVERBOOKED' ? 'Overbooked' : capLevel === 'HIGH' ? 'High' : 'Open'}
                </span>
                <span className="tnum text-[11px] font-medium text-slate-500">
                  {floorOrders.length} orders · {activePlans.length} loaded
                </span>
              </div>
            </div>
          </div>
        </button>
      </div>

      {/* Middle Row: Production Output vs Target Chart (8 cols) + Operational Alerts (4 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="mes-card rounded-2xl border border-white/80 bg-white p-5 lg:col-span-8">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0D8A8C]">
                <BarChart2 className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-[15px] font-bold text-slate-900">
                  Production Output vs Target (Last {daysWindow} Working Days)
                </h3>
                <p className="text-xs text-slate-500">
                  Live from active ramp-up plans &amp; floor logs (Fridays/holidays excluded)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#0D8A8C]" /> Actual
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-5 border-t-2 border-dashed border-[#F59E0B]" /> Target
              </span>
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trendData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="targetAmberShade" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 10px 25px -5px rgba(15,23,42,0.1)',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="target"
                  name="Target (pcs)"
                  stroke="#F59E0B"
                  strokeWidth={2.2}
                  strokeDasharray="6 4"
                  fill="url(#targetAmberShade)"
                  dot={{ r: 4, fill: '#FFFFFF', stroke: '#F59E0B', strokeWidth: 2 }}
                  activeDot={{ r: 5.5, fill: '#F59E0B', stroke: '#FFFFFF', strokeWidth: 2 }}
                />
                <Line
                  type="monotone"
                  dataKey="actual"
                  name="Actual (pcs)"
                  stroke="#0D8A8C"
                  strokeWidth={2.6}
                  dot={{ r: 4.5, fill: '#0D8A8C', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                  activeDot={{ r: 6, fill: '#0D8A8C', stroke: '#FFFFFF', strokeWidth: 2 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Operational Alerts Panel */}
        <div className="mes-card flex flex-col rounded-2xl border border-white/80 bg-white p-5 lg:col-span-4">
          <div className="mb-4 flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-[15px] font-bold text-slate-900">Operational Alerts</h3>
              <p className="text-xs text-slate-500">
                Computed from plans, Risk Matrix &amp; SMV gate
              </p>
            </div>
          </div>

          <div className="flex-1 space-y-2.5">
            {draftCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate?.('ie')}
                className="flex w-full items-center gap-3 rounded-xl border border-red-200/90 bg-[#FFF2F2] p-3.5 text-left transition hover:bg-red-50"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900">
                    {draftCount} Draft SMV awaiting approval
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-600">
                    Blocked from Line Loading Gantt until approved by IE.
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-red-600" />
              </button>
            )}

            {totals.overbookedPlans.map((p) => {
              const ord = data.orders.find((o) => o.id === p.order_style_id);
              const line = data.lines.find((l) => l.id === p.line_id);
              return (
                <button
                  type="button"
                  key={`ob-${p.id}`}
                  onClick={() => onNavigate?.('loading')}
                  className="flex w-full items-center gap-3 rounded-xl border border-red-200/90 bg-[#FFF2F2] p-3.5 text-left transition hover:bg-red-50"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900">
                      Overbooked: {ord?.style_id} on {line?.code}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      Utilization {fmtPct(p.utilization_pct)} exceeds 100% capacity.
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-red-600" />
                </button>
              );
            })}

            {totals.latePlans.map((p) => {
              const ord = data.orders.find((o) => o.id === p.order_style_id);
              return (
                <button
                  type="button"
                  key={`late-${p.id}`}
                  onClick={() => onNavigate?.('catchup')}
                  className="flex w-full items-center gap-3 rounded-xl border border-amber-200/90 bg-amber-50/90 p-3.5 text-left transition hover:bg-amber-100/70"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900">
                      Late Risk: {ord?.style_id}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      End {p.projected_end} is past Ex-Factory {ord?.ex_factory}.
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-amber-700" />
                </button>
              );
            })}

            {riskAlerts > 0 && (
              <button
                type="button"
                onClick={() => onNavigate?.('sops')}
                className="flex w-full items-center gap-3 rounded-xl border border-red-200/90 bg-[#FFF2F2] p-3.5 text-left transition hover:bg-red-50"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900">
                    {riskAlerts} Red Risk Matrix Gate(s)
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600">
                    Open T&amp;A, Risk &amp; Samples to clear pre-production blockers.
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-red-600" />
              </button>
            )}

            {totalAlerts === 0 && (
              <div className="flex items-start gap-3 rounded-xl border border-emerald-200/90 bg-emerald-50/90 p-3.5 text-xs">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  <div className="font-bold text-emerald-950">All Clear</div>
                  <div className="mt-0.5 text-[11px] text-emerald-800">
                    No overbooked lines, late shipments, or unapproved SMVs.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Line Performance (5 cols) + Order Snapshot (7 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Line Performance (Net Efficiency) */}
        <div className="mes-card rounded-2xl border border-white/80 bg-white p-5 lg:col-span-5">
          <div className="mb-4 flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0D8A8C]">
              <Users className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-[15px] font-bold text-slate-900">
                Line Performance (Net Efficiency)
              </h3>
              <p className="text-xs text-slate-500">Active manpower (operators + helpers)</p>
            </div>
          </div>

          <div className="space-y-4">
            {linePerfRows.map(({ line, pcs, eff, totalM }) => {
              const barColor =
                eff >= 65 ? 'bg-[#0D8A8C]' : eff >= 50 ? 'bg-amber-500' : 'bg-red-500';
              const clampedWidth = eff > 0 ? Math.min(100, Math.max(6, eff)) : 4;
              return (
                <button
                  key={line.id}
                  type="button"
                  onClick={() => onNavigate?.('floor')}
                  className="block w-full text-left transition hover:opacity-85"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                    <div className="truncate">
                      <span className="font-bold text-slate-900">{line.code}</span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="tnum font-semibold text-slate-600">
                        {line.std_operators}+{line.std_helpers} ({totalM}M)
                      </span>
                    </div>
                    <div className="tnum shrink-0 font-bold text-slate-800">
                      {fmtInt(pcs)} pcs · {fmtPct(eff)}
                    </div>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${clampedWidth}%` }}
                    />
                  </div>
                </button>
              );
            })}

            {linePerfRows.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">
                No sewing lines configured for this floor.
              </div>
            )}
          </div>
        </div>

        {/* Order Snapshot */}
        <div className="mes-card rounded-2xl border border-white/80 bg-white p-5 lg:col-span-7">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-[#0D8A8C]">
                <ShoppingCart className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-[15px] font-bold text-slate-900">Order Snapshot</h3>
                <p className="text-xs text-slate-500">Critical buyer orders &amp; ex-factory schedule</p>
              </div>
            </div>

            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('orders')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0D8A8C] hover:text-[#086365]"
              >
                View all <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="rounded-lg bg-[#EEF4FA] text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="rounded-l-lg px-3.5 py-2.5">Style</th>
                  <th className="px-3 py-2.5">Buyer</th>
                  <th className="px-3 py-2.5 text-right">Qty</th>
                  <th className="px-3 py-2.5">Ex-Factory</th>
                  <th className="rounded-r-lg px-3.5 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedSnapshot.map((o) => (
                  <tr
                    key={o.id}
                    onClick={() => onNavigate?.('orders')}
                    className="cursor-pointer transition hover:bg-slate-50/90"
                  >
                    <td className="px-3.5 py-3 font-extrabold text-slate-900">{o.style_id}</td>
                    <td className="px-3 py-3 text-slate-600">{o.buyer}</td>
                    <td className="tnum px-3 py-3 text-right font-bold text-slate-900">
                      {fmtInt(o.qty)}
                    </td>
                    <td className="tnum px-3 py-3 text-slate-600">{o.ex_factory}</td>
                    <td className="px-3.5 py-3 text-right">{renderOrderStatusPill(o.status)}</td>
                  </tr>
                ))}
                {sortedSnapshot.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-400">
                      No buyer orders found. Click <strong>+ New Order</strong> to add one.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
