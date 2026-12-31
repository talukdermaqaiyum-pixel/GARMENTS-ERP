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
  ChevronDown,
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
import { isAdminRole, type EfficiencyBasis, type ErpDataset, type Profile, type WebRoute } from '../types/erp';
import {
  addDaysIso,
  calculateRampUp,
  capacityStatus,
  capacityUtilizationPct,
  computePlanLiveForecast,
  dhuPct,
  directManpower,
  earnedMinutes,
  effectiveManpower,
  entryWorkingHours,
  evaluateOrderExFactoryRisk,
  fmtInt,
  fmtPct,
  grossAvailableMinutes,
  grossEfficiencyPct,
  isFullDaySlot,
  isWorkingDayIso,
  netAvailableMinutes,
  netEfficiencyPct,
  nptPct,
  peakPlanEffByTier,
  planCapacityBeforeExFactoryMin,
  requiredMinutes,
  standardPlanningLadder,
} from '../lib/ieFormulas';
import { isSupabaseConfigured, supabaseConfigDiagnostic } from '../lib/supabaseClient';
import { TODAY_ISO } from '../data/seedData';
import { PastelKpiCard } from '../components/PastelKpiCard';
import { sumOrderShippedQty } from '../lib/orderLifecycle';

interface Props {
  data: ErpDataset;
  profile: Profile;
  efficiencyBasis?: EfficiencyBasis;
  onNavigate?: (route: WebRoute) => void;
  onOpenImport?: () => void;
}

export const DashboardPage: React.FC<Props> = ({
  data,
  profile,
  efficiencyBasis = 'HELPER_INCLUSIVE',
  onNavigate,
  onOpenImport,
}) => {
  const [floorFilter, setFloorFilter] = useState('ALL');
  const [daysWindow, setDaysWindow] = useState<6 | 10 | 14>(6);

  const canImport = isAdminRole(profile.role) || profile.role === 'planner' || profile.role === 'ie';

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
          effectiveManpower(e.operators, e.helpers, efficiencyBasis),
          entryWorkingHours(e.hour_slot, getShiftHours(e.line_id, e.order_style_id), e.actual_hours),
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
    const forecastEndByPlanId = new Map<string, string>();
    activePlans.forEach((p) => {
      const line = data.lines.find((l) => l.id === p.line_id);
      const shift = data.shifts.find((sh) => sh.id === p.shift_id);
      const ord = data.orders.find((o) => o.id === p.order_style_id);
      if (!line || !shift || !ord) return;
      const std = data.standards.find((st) => st.id === p.standard_id) ?? data.standards.find((st) => st.order_style_id === p.order_style_id);
      const smv = std?.smv ?? getSmv(p.order_style_id);
      const req = requiredMinutes(p.qty, smv);
      const ladder =
        std?.learning_curve && std.learning_curve.length > 0
          ? std.learning_curve
          : standardPlanningLadder(smv, Boolean(p.is_repeat_style));
      const manpower = effectiveManpower(line.std_operators, line.std_helpers, efficiencyBasis);
      const targetEffPct = peakPlanEffByTier(ord.complexity, smv);
      const cap = planCapacityBeforeExFactoryMin({
        startDate: p.start_date,
        exFactory: ord.ex_factory,
        manpower,
        workingHours: shift.net_hours,
        targetEffPct,
        learningCurve: ladder,
        holidays: holidaySet,
        feedingTimeMin: p.feeding_time_min ?? 0,
      });
      totalReqMin += req;
      totalCapMin += cap > 0 ? cap : (p.utilization_pct > 0 ? req / (p.utilization_pct / 100) : 0);

      const planProd = data.production.filter((pr) => pr.line_id === p.line_id && pr.order_style_id === p.order_style_id);
      let producedQty = 0;
      let lastLogDateIso: string | null = null;
      let hasLogOnAsOfDate = false;
      const byDate = new Map<string, { qty: number; hasFullDay: boolean }>();
      planProd.forEach((e) => {
        producedQty += e.good_qty;
        if (!lastLogDateIso || e.date > lastLogDateIso) lastLogDateIso = e.date;
        if (e.date === TODAY_ISO && e.good_qty > 0) hasLogOnAsOfDate = true;
        const cur = byDate.get(e.date) ?? { qty: 0, hasFullDay: false };
        cur.qty += e.good_qty;
        if (isFullDaySlot(e.hour_slot)) cur.hasFullDay = true;
        byDate.set(e.date, cur);
      });
      let completedDaysQty = 0;
      let completedDaysCount = 0;
      byDate.forEach((agg, dateIso) => {
        if (agg.qty > 0 && (dateIso < TODAY_ISO || agg.hasFullDay)) {
          completedDaysQty += agg.qty;
          completedDaysCount++;
        }
      });
      const liveForecast = computePlanLiveForecast({
        planQty: p.qty,
        producedQty,
        baselineProjectedEndIso: p.projected_end,
        startDateIso: p.start_date,
        asOfIso: TODAY_ISO,
        exFactoryIso: ord.ex_factory,
        manpower,
        workingHours: shift.net_hours,
        targetEffPct,
        smvMin: smv,
        learningCurve: ladder,
        feedingTimeMin: p.feeding_time_min ?? 0,
        holidays: holidaySet,
        completedDaysQty,
        completedDaysCount,
        hasLogOnAsOfDate,
        lastLogDateIso,
      });
      forecastEndByPlanId.set(p.id, liveForecast.forecastEndIso);
    });
    const avgUtil = capacityUtilizationPct(totalReqMin, totalCapMin);

    return {
      good,
      dailyCount,
      hourlyCount,
      hasProdLogs: todayProd.length > 0,
      hasCapacityData: activePlans.length > 0 && totalCapMin > 0,
      grossEff: grossEfficiencyPct(earned, gross),
      netEff: netEfficiencyPct(earned, net),
      nptPctVal: nptPct(npt, gross),
      dhu: dhuPct(defects, checked),
      defects,
      checked,
      avgUtil,
      latePlans: activePlans.filter((p) => {
        const ord = data.orders.find((o) => o.id === p.order_style_id);
        const effEnd = forecastEndByPlanId.get(p.id) ?? p.projected_end;
        return ord && effEnd > ord.ex_factory;
      }),
      overbookedPlans: activePlans.filter((p) => p.utilization_pct > 100),
    };
  }, [todayProd, todayQc, activePlans, data.lines, data.shifts, data.orders, data.plans, data.standards, data.production, holidaySet, efficiencyBasis]);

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
    const lineMap = new Map(data.lines.map((l) => [l.id, l]));
    const shiftMap = new Map(data.shifts.map((sh) => [sh.id, sh]));
    const orderMap = new Map(data.orders.map((o) => [o.id, o]));
    const smvByOrder = new Map(data.standards.map((s) => [s.order_style_id, s.smv]));

    activePlans.forEach((p) => {
      const line = lineMap.get(p.line_id);
      const shift = shiftMap.get(p.shift_id);
      const ord = orderMap.get(p.order_style_id);
      if (!line || !shift) return;
      const smv = smvByOrder.get(p.order_style_id) ?? 18;
      const ramp = calculateRampUp({
        orderQty: p.qty,
        manpower: effectiveManpower(line.std_operators, line.std_helpers, efficiencyBasis),
        workingHours: shift.net_hours,
        targetEffPct: peakPlanEffByTier(ord?.complexity, smv),
        smvMin: smv,
        learningCurve: standardPlanningLadder(smv, Boolean(p.is_repeat_style)),
        startDate: p.start_date,
        holidays: holidaySet,
        feedingTimeMin: p.feeding_time_min ?? 0,
      });
      let prevCum = 0;
      ramp.schedule.forEach((row) => {
        const clampedPcs = Math.max(0, row.cumulative - prevCum);
        prevCum = row.cumulative;
        targetByDate[row.date] = (targetByDate[row.date] ?? 0) + clampedPcs;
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
  }, [activePlans, data.lines, data.shifts, data.orders, data.standards, data.production, lineIds, holidaySet, daysWindow, efficiencyBasis]);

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

  const orderRisks = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateOrderExFactoryRisk>>();
    floorOrders.forEach((ord) => {
      const ordPlans = data.plans.filter((p) => p.order_style_id === ord.id);
      const allocatedQty = ordPlans.reduce((s, p) => s + p.qty, 0);
      const producedQty = data.production
        .filter((pr) => pr.order_style_id === ord.id)
        .reduce((s, pr) => s + pr.good_qty, 0);
      const maxProjectedEndIso = ordPlans.reduce<string | null>((max, p) => {
        const line = data.lines.find((l) => l.id === p.line_id);
        const shift = data.shifts.find((sh) => sh.id === p.shift_id);
        const std = data.standards.find((st) => st.id === p.standard_id) ?? data.standards.find((st) => st.order_style_id === p.order_style_id);
        const smv = std?.smv ?? 18;
        let effEnd = p.projected_end;
        if (line && shift) {
          const planProd = data.production.filter((pr) => pr.line_id === p.line_id && pr.order_style_id === p.order_style_id);
          let pQty = 0;
          let lastLogDateIso: string | null = null;
          let hasLogOnAsOfDate = false;
          const byDate = new Map<string, { qty: number; hasFullDay: boolean }>();
          planProd.forEach((e) => {
            pQty += e.good_qty;
            if (!lastLogDateIso || e.date > lastLogDateIso) lastLogDateIso = e.date;
            if (e.date === TODAY_ISO && e.good_qty > 0) hasLogOnAsOfDate = true;
            const cur = byDate.get(e.date) ?? { qty: 0, hasFullDay: false };
            cur.qty += e.good_qty;
            if (isFullDaySlot(e.hour_slot)) cur.hasFullDay = true;
            byDate.set(e.date, cur);
          });
          let completedDaysQty = 0;
          let completedDaysCount = 0;
          byDate.forEach((agg, dateIso) => {
            if (agg.qty > 0 && (dateIso < TODAY_ISO || agg.hasFullDay)) {
              completedDaysQty += agg.qty;
              completedDaysCount++;
            }
          });
          const ladder =
            std?.learning_curve && std.learning_curve.length > 0
              ? std.learning_curve
              : standardPlanningLadder(smv, Boolean(p.is_repeat_style));
          effEnd = computePlanLiveForecast({
            planQty: p.qty,
            producedQty: pQty,
            baselineProjectedEndIso: p.projected_end,
            startDateIso: p.start_date,
            asOfIso: TODAY_ISO,
            exFactoryIso: ord.ex_factory,
            manpower: effectiveManpower(line.std_operators, line.std_helpers, efficiencyBasis),
            workingHours: shift.net_hours,
            targetEffPct: peakPlanEffByTier(ord.complexity, smv),
            smvMin: smv,
            learningCurve: ladder,
            feedingTimeMin: p.feeding_time_min ?? 0,
            holidays: holidaySet,
            completedDaysQty,
            completedDaysCount,
            hasLogOnAsOfDate,
            lastLogDateIso,
          }).forecastEndIso;
        }
        return !max || effEnd > max ? effEnd : max;
      }, null);
      const shippedQty = sumOrderShippedQty(ord.id, data.wipLogs);
      map.set(
        ord.id,
        evaluateOrderExFactoryRisk({
          orderQty: ord.qty,
          allocatedQty,
          producedQty,
          shippedQty,
          status: ord.status,
          exFactoryIso: ord.ex_factory,
          asOfIso: TODAY_ISO,
          maxProjectedEndIso,
          holidays: holidaySet,
        }),
      );
    });
    return map;
  }, [floorOrders, data.plans, data.production, data.wipLogs, data.lines, data.shifts, data.standards, holidaySet, efficiencyBasis]);

  const exFactoryRedAlerts = useMemo(
    () =>
      floorOrders
        .map((ord) => ({ ord, risk: orderRisks.get(ord.id)! }))
        .filter(({ risk }) => risk && risk.isRedAlert)
        .sort((a, b) => a.risk.workingDaysLeft - b.risk.workingDaysLeft),
    [floorOrders, orderRisks],
  );

  const hasTrendData = useMemo(
    () => trendData.some((d) => d.actual > 0 || d.target > 0),
    [trendData],
  );

  const linePerfRows = useMemo(() => {
    return filteredLines.slice(0, 6).map((line) => {
      const lineLogs = todayProd.filter((p) => p.line_id === line.id);
      const hasPlan = data.plans.some((p) => p.line_id === line.id);
      const hasLogs = lineLogs.length > 0;
      const pcs = lineLogs.reduce((s, e) => s + e.good_qty, 0);
      const earned = lineLogs.reduce((s, e) => s + earnedMinutes(e.good_qty, getSmv(e.order_style_id)), 0);
      const gross = lineLogs.reduce(
        (s, e) =>
          s +
          grossAvailableMinutes(
            effectiveManpower(e.operators, e.helpers, efficiencyBasis),
            entryWorkingHours(e.hour_slot, getShiftHours(e.line_id, e.order_style_id), e.actual_hours),
          ),
        0,
      );
      const npt = lineLogs.reduce((s, e) => s + e.npt_min, 0);
      const net = netAvailableMinutes(gross, npt);
      const eff = netEfficiencyPct(earned, net);
      const totalM = directManpower(line.std_operators, line.std_helpers);
      return { line, pcs, eff, totalM, hasPlan, hasLogs };
    });
  }, [filteredLines, todayProd, data.standards, data.plans, data.shifts, efficiencyBasis]);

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
    exFactoryRedAlerts.length +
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
      {/* Hero Header Band with Photorealistic Industrial Sewing Banner */}
      <div className="relative overflow-hidden rounded-2xl px-1 pb-2 pt-1">
        {/* Photorealistic Sewing Machine Banner blended seamlessly on the right */}
        <div
          className="pointer-events-none absolute inset-y-0 right-0 hidden w-[460px] overflow-hidden rounded-r-2xl md:block"
          aria-hidden="true"
        >
          <img
            src="/hero-sewing-banner.jpg"
            alt=""
            className="h-full w-full object-cover object-right opacity-80 mix-blend-multiply"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#ebf3fb] via-[#ebf3fb]/70 to-teal-500/10" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#eff6fc]/65 via-transparent to-[#ebf3fb]/40" />
        </div>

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
              {efficiencyBasis === 'OPERATOR_ONLY'
                ? 'Operator-only manpower (M = operators)'
                : 'Helper-inclusive manpower (M = operators + helpers)'}{' '}
              · Peak Plan Eff% (65/55/50) · Net efficiency ≥ Gross when NPT &gt; 0.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canImport && onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-teal-200/90 bg-white/95 px-3.5 text-xs font-bold text-teal-800 shadow-xs backdrop-blur-xs transition hover:bg-teal-50"
              >
                <Upload className="h-3.5 w-3.5 text-[#0D8A8C]" />
                Import Excel/CSV
              </button>
            )}

            <div
              title={isSupabaseConfigured ? 'Connected to live Supabase PostgreSQL' : (supabaseConfigDiagnostic ?? 'Demo Mode')}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold shadow-xs backdrop-blur-xs ${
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
              className="inline-flex h-9 items-center gap-1 rounded-full border border-indigo-200/90 bg-[#EEF3FF]/95 px-3.5 text-xs font-bold text-[#3555C8] shadow-xs backdrop-blur-xs transition hover:bg-indigo-100/80"
            >
              <span>Role: {profile.role.toUpperCase()}</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-80" />
            </button>
          </div>
        </div>

        {/* Second Row: Filter Pills & Action Buttons */}
        <div className="relative z-10 mt-4 flex flex-wrap items-center gap-2 sm:gap-2.5">
          <select
            value={floorFilter}
            onChange={(e) => setFloorFilter(e.target.value)}
            aria-label="Filter by floor"
            className="h-10 min-w-[130px] flex-1 rounded-xl border border-slate-200/90 bg-white/95 px-3.5 pr-8 text-xs font-semibold text-slate-800 shadow-2xs focus:border-teal-600 focus:outline-none sm:flex-none"
          >
            <option value="ALL">All Floors</option>
            {data.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <div className="relative inline-flex min-w-[175px] flex-1 items-center sm:flex-none">
            <Calendar className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-500" />
            <select
              value={daysWindow}
              onChange={(e) => setDaysWindow(Number(e.target.value) as 6 | 10 | 14)}
              aria-label="Working days window"
              className="h-10 w-full rounded-xl border border-slate-200/90 bg-white/95 pl-8 pr-7 text-xs font-semibold text-slate-800 shadow-2xs focus:border-teal-600 focus:outline-none"
            >
              <option value={6}>Last 6 Working Days</option>
              <option value={10}>Last 10 Working Days</option>
              <option value={14}>Last 14 Working Days</option>
            </select>
          </div>

          {onNavigate && (
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <button
                type="button"
                onClick={() => onNavigate('orders')}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0D8A8C] px-4 text-xs font-bold text-white shadow-sm shadow-teal-900/15 transition hover:bg-[#0A7072] sm:flex-none"
              >
                <Plus className="h-4 w-4" /> New Order
              </button>

              <button
                type="button"
                onClick={() => onNavigate('loading')}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-3.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50 sm:flex-none sm:px-4"
              >
                <Calendar className="h-3.5 w-3.5 text-slate-600" /> Line Gantt
              </button>

              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-3.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50 sm:flex-none sm:px-4"
              >
                <BarChart2 className="h-3.5 w-3.5 text-slate-600" /> Reports
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Step 0 First-Time Factory Setup Guide (auto-hides once >=1 active Line & Shift exist) */}
      {isAdminRole(profile.role) &&
        (data.lines.filter((l) => l.active).length === 0 || data.shifts.filter((s) => s.active).length === 0) && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50/90 px-5 py-4 shadow-xs">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-800">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Step 0: First-Time Factory Setup
              </div>
              <p className="mt-1 text-xs text-amber-900/90">
                Configure active <strong>Sewing Lines</strong>, <strong>Shifts</strong>, <strong>Holidays</strong>, and your{' '}
                <strong>{efficiencyBasis === 'OPERATOR_ONLY' ? 'Operator-Only' : 'Helper-Inclusive'}</strong> formula rule before loading orders.
              </p>
              <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-semibold">
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${data.lines.filter((l) => l.active).length > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-amber-800 border border-amber-200'}`}>
                  {data.lines.filter((l) => l.active).length > 0 ? <CheckCircle2 className="h-3 w-3" /> : '○'} Lines ({data.lines.filter((l) => l.active).length})
                </span>
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${data.shifts.filter((s) => s.active).length > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-amber-800 border border-amber-200'}`}>
                  {data.shifts.filter((s) => s.active).length > 0 ? <CheckCircle2 className="h-3 w-3" /> : '○'} Shifts ({data.shifts.filter((s) => s.active).length})
                </span>
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${data.holidays.length > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-amber-800 border border-amber-200'}`}>
                  {data.holidays.length > 0 ? <CheckCircle2 className="h-3 w-3" /> : '○'} Holidays ({data.holidays.length})
                </span>
              </div>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('master')}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-bold text-white shadow-xs transition hover:bg-amber-700"
              >
                Open Master Data &amp; SOPs <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

      {/* 4 Pastel Gradient KPI Cards using shared PastelKpiCard */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <PastelKpiCard
          title="Good Output Today"
          value={totals.hasProdLogs ? `${fmtInt(totals.good)} pcs` : 'No data'}
          subtitle={
            totals.hasProdLogs
              ? totals.dailyCount > 0
                ? `${totals.dailyCount} daily · ${totals.hourlyCount} hourly slots`
                : `${todayProd.length} logged hour slots`
              : '0 entries logged today'
          }
          icon={<Factory className="h-5 w-5" />}
          tone="teal"
          onClick={() => onNavigate?.('floor')}
        />

        <PastelKpiCard
          title="Net / Gross Efficiency"
          value={totals.hasProdLogs ? fmtPct(totals.netEff) : 'No data'}
          badge={
            totals.hasProdLogs
              ? {
                  label: totals.netEff >= 65 ? '● On Target' : '▲ Watch',
                  tone: totals.netEff >= 65 ? 'success' : 'warning',
                }
              : { label: 'No data', tone: 'neutral' }
          }
          subtitle={
            totals.hasProdLogs
              ? `Gross ${fmtPct(totals.grossEff)} · NPT ${fmtPct(totals.nptPctVal)}`
              : 'No floor logs today'
          }
          icon={<Target className="h-5 w-5" />}
          tone="amber"
          onClick={() => onNavigate?.('floor')}
        />

        <PastelKpiCard
          title="Quality (DHU %)"
          value={totals.checked > 0 ? fmtPct(totals.dhu, 2) : 'No data'}
          badge={
            totals.checked > 0
              ? {
                  label: totals.dhu <= 5 ? '● Good' : '▲ Alert',
                  tone: totals.dhu <= 5 ? 'success' : 'danger',
                }
              : { label: 'No data', tone: 'neutral' }
          }
          subtitle={
            totals.checked > 0
              ? `${totals.defects} defects / ${totals.checked} checked`
              : '0 inspected today'
          }
          icon={<ShieldCheck className="h-5 w-5" />}
          tone="emerald"
          onClick={() => onNavigate?.('quality')}
        />

        <PastelKpiCard
          title="Capacity Utilization"
          value={totals.hasCapacityData ? fmtPct(totals.avgUtil) : 'No data'}
          badge={
            totals.hasCapacityData
              ? {
                  label:
                    capLevel === 'OVERBOOKED'
                      ? '▲ Overbooked'
                      : capLevel === 'HIGH'
                        ? '● High'
                        : '● Balanced',
                  tone:
                    capLevel === 'OVERBOOKED'
                      ? 'danger'
                      : capLevel === 'HIGH'
                        ? 'warning'
                        : 'success',
                }
              : { label: 'No data', tone: 'neutral' }
          }
          subtitle={`${floorOrders.length} orders · ${activePlans.length} loaded`}
          icon={<Layers className="h-5 w-5" />}
          tone="indigo"
          onClick={() => onNavigate?.('capacity')}
        />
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

          {hasTrendData ? (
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
          ) : (
            <div className="flex h-56 w-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 text-center">
              <div className="text-sm font-bold text-slate-600">No data</div>
              <div className="mt-1 text-xs text-slate-400">
                No active line plans or floor output recorded in the last {daysWindow} working days.
              </div>
            </div>
          )}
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

            {exFactoryRedAlerts.map(({ ord, risk }) => (
              <button
                type="button"
                key={`exrisk-${ord.id}`}
                onClick={() => onNavigate?.(risk.code === 'LATE_PLAN' ? 'catchup' : 'loading')}
                className="flex w-full items-center gap-3 rounded-xl border border-red-300 bg-[#FFF0F0] p-3.5 text-left transition hover:bg-red-50"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-red-950">
                    {risk.label}: {ord.style_id} ({ord.buyer})
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-red-800">
                    {risk.reason}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-red-600" />
              </button>
            ))}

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
            {linePerfRows.map(({ line, pcs, eff, totalM, hasPlan, hasLogs }) => {
              const barColor = !hasLogs
                ? 'bg-slate-300'
                : eff >= 65
                  ? 'bg-[#0D8A8C]'
                  : eff >= 50
                    ? 'bg-amber-500'
                    : 'bg-red-500';
              const clampedWidth = hasLogs && eff > 0 ? Math.min(100, Math.max(4, eff)) : 0;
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
                    <div className={`tnum shrink-0 font-bold ${hasLogs ? 'text-slate-800' : 'text-slate-400'}`}>
                      {hasLogs
                        ? `${fmtInt(pcs)} pcs · ${fmtPct(eff)}`
                        : hasPlan
                          ? 'No data'
                          : 'Idle · No target'}
                    </div>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                    {clampedWidth > 0 && (
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                        style={{ width: `${clampedWidth}%` }}
                      />
                    )}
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
        <div className="mes-card rounded-2xl border border-white/80 bg-white p-4 sm:p-5 lg:col-span-7">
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
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-bold text-[#0D8A8C] transition hover:bg-teal-50 hover:text-[#086365]"
              >
                View all <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Mobile Compact Order Cards (< sm) */}
          <div className="space-y-2.5 sm:hidden">
            {sortedSnapshot.map((o) => {
              const risk = orderRisks.get(o.id);
              return (
                <button
                  key={`m-${o.id}`}
                  type="button"
                  onClick={() => onNavigate?.('orders')}
                  className={`block w-full rounded-xl border p-3 text-left transition ${
                    risk?.isRedAlert
                      ? 'border-red-200 bg-red-50/45'
                      : 'border-slate-200/80 bg-slate-50/50 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-extrabold text-slate-900">{o.style_id}</div>
                      <div className="truncate text-[11px] text-slate-500">{o.buyer}</div>
                    </div>
                    {renderOrderStatusPill(o.status)}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="tnum font-bold text-slate-800">{fmtInt(o.qty)} pcs</span>
                    <span className={`tnum ${risk?.isRedAlert ? 'font-bold text-red-700' : 'text-slate-600'}`}>
                      Ex-F: {o.ex_factory}
                    </span>
                  </div>
                  {risk?.isRedAlert && (
                    <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                      {risk.label}
                    </span>
                  )}
                </button>
              );
            })}
            {sortedSnapshot.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-400">
                No buyer orders found. Click <strong>+ New Order</strong> to add one.
              </div>
            )}
          </div>

          {/* Tablet/Desktop Table (sm+) */}
          <div className="erp-scroll hidden overflow-x-auto sm:block">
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
                {sortedSnapshot.map((o) => {
                  const risk = orderRisks.get(o.id);
                  return (
                    <tr
                      key={o.id}
                      onClick={() => onNavigate?.('orders')}
                      className={`cursor-pointer transition hover:bg-slate-50/90 ${risk?.isRedAlert ? 'bg-red-50/40' : ''}`}
                    >
                      <td className="px-3.5 py-3 font-extrabold text-slate-900">
                        <div>{o.style_id}</div>
                        {risk?.isRedAlert && (
                          <span className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                            {risk.label}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-slate-600">{o.buyer}</td>
                      <td className="tnum px-3 py-3 text-right font-bold text-slate-900">
                        {fmtInt(o.qty)}
                      </td>
                      <td className={`tnum px-3 py-3 ${risk?.isRedAlert ? 'font-bold text-red-700' : 'text-slate-600'}`}>
                        {o.ex_factory}
                      </td>
                      <td className="px-3.5 py-3 text-right">{renderOrderStatusPill(o.status)}</td>
                    </tr>
                  );
                })}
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
