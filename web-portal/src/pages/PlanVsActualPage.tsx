import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Factory,
  Search,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { ErpDataset, HourlyProduction, WebRoute } from '../types/erp';
import {
  achievementTone,
  addDaysIso,
  calculateRampUp,
  computeCatchUpMetrics,
  directManpower,
  earnedMinutes,
  entryWorkingHours,
  fmtInt,
  fmtNum,
  fmtPct,
  grossAvailableMinutes,
  isFullDaySlot,
  netAvailableMinutes,
  netEfficiencyPct,
  standardPeakPlanEffPct,
  standardPlanningLadder,
} from '../lib/ieFormulas';
import { downloadCsv } from '../lib/exportCsv';
import { TODAY_ISO } from '../data/seedData';
import { StatusBadge } from '../components/StatusBadge';
import {
  PlanDrilldownPanel,
  type DrilldownDayRow,
  type PlanComparisonRow,
} from '../components/PlanDrilldownPanel';

interface Props {
  data: ErpDataset;
  onNavigate?: (route: WebRoute) => void;
}

export const PlanVsActualPage: React.FC<Props> = ({ data, onNavigate }) => {
  const [asOfDate, setAsOfDate] = useState(TODAY_ISO);
  const [floorFilter, setFloorFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'AT_RISK' | 'BEHIND' | 'ON_TRACK' | 'COMPLETED'>('ALL');
  const [search, setSearch] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);

  const holidaySet = useMemo(() => new Set(data.holidays.map((h) => h.date)), [data.holidays]);

  const rows = useMemo<PlanComparisonRow[]>(() => {
    return data.plans
      .map((plan) => {
        const line = data.lines.find((l) => l.id === plan.line_id);
        const ord = data.orders.find((o) => o.id === plan.order_style_id);
        const shift = data.shifts.find((sh) => sh.id === plan.shift_id);
        const std = data.standards.find((s) => s.order_style_id === plan.order_style_id);
        if (!line || !ord) return null;

        const smv = std?.smv ?? 18;
        const effPct = std?.target_eff ?? standardPeakPlanEffPct(smv);
        const shiftHours = shift?.net_hours ?? 10;
        const manpower = directManpower(line.std_operators, line.std_helpers);
        const isRepeat = Boolean(plan.is_repeat_style);
        const ladder = standardPlanningLadder(smv, isRepeat);

        const ramp = calculateRampUp({
          orderQty: plan.qty,
          manpower,
          workingHours: shiftHours,
          targetEffPct: effPct,
          smvMin: smv,
          learningCurve: ladder,
          startDate: plan.start_date,
          holidays: holidaySet,
        });

        // Production entries linked to this line & order
        const prodEntries = data.production.filter(
          (p) => p.line_id === plan.line_id && p.order_style_id === plan.order_style_id,
        );
        const byDate = new Map<string, HourlyProduction[]>();
        prodEntries.forEach((p) => {
          const list = byDate.get(p.date) ?? [];
          list.push(p);
          byDate.set(p.date, list);
        });

        const plannedCumToDate = ramp.schedule
          .filter((d) => d.date <= asOfDate)
          .reduce((max, d) => Math.max(max, d.cumulative), 0);

        const actualCumToDate = prodEntries
          .filter((p) => p.date <= asOfDate)
          .reduce((sum, p) => sum + p.good_qty, 0);

        const actualOnAsOfDate = (byDate.get(asOfDate) ?? []).reduce((sum, p) => sum + p.good_qty, 0);

        const activeDaysToDate = ramp.schedule.filter((d) => d.date <= asOfDate);
        const dayIndex = activeDaysToDate.length;
        const todayScheduleRow = ramp.schedule.find((d) => d.date === asOfDate);
        const todayCurvePct =
          todayScheduleRow?.curvePct ??
          activeDaysToDate[activeDaysToDate.length - 1]?.curvePct ??
          ladder[0] ??
          100;

        // Build complete day-by-day rows (plan schedule + any extra actual dates)
        const allDatesSet = new Set<string>(ramp.schedule.map((d) => d.date));
        byDate.forEach((_val, dt) => allDatesSet.add(dt));
        const allDates = [...allDatesSet].sort();

        const scheduleByDate = new Map(ramp.schedule.map((d) => [d.date, d]));
        let runningActual = 0;
        let runningPlan = 0;
        let extraDayCounter = ramp.schedule.length;

        const scheduleRows: DrilldownDayRow[] = allDates.map((dt) => {
          const s = scheduleByDate.get(dt);
          const dayLogs = byDate.get(dt) ?? [];
          const actualPcs = dayLogs.reduce((sum, p) => sum + p.good_qty, 0);
          runningActual += actualPcs;
          if (s) runningPlan = s.cumulative;

          let earned = 0;
          let gross = 0;
          let npt = 0;
          let hasDaily = false;
          let hasHourly = false;
          dayLogs.forEach((e) => {
            if (isFullDaySlot(e.hour_slot)) hasDaily = true;
            else hasHourly = true;
            const hrs = entryWorkingHours(e.hour_slot, shiftHours);
            earned += earnedMinutes(e.good_qty, smv);
            gross += grossAvailableMinutes(directManpower(e.operators, e.helpers), hrs);
            npt += e.npt_min;
          });

          const plannedPcs = s ? Math.min(s.plannedPcs, Math.max(0, plan.qty - (s.cumulative - Math.min(s.plannedPcs, s.cumulative)))) : 0;
          const entryType: DrilldownDayRow['entryType'] =
            hasDaily && hasHourly ? 'MIXED' : hasDaily ? 'DAILY' : hasHourly ? 'HOURLY' : 'NONE';

          return {
            day: s ? s.day : ++extraDayCounter,
            date: dt,
            curvePct: s?.curvePct ?? 100,
            plannedPcs: s ? s.plannedPcs : 0,
            actualPcs,
            dailyVariance: actualPcs - (s ? s.plannedPcs : 0),
            cumPlan: s ? s.cumulative : Math.max(runningPlan, plannedPcs),
            cumActual: runningActual,
            netEffPct: netEfficiencyPct(earned, netAvailableMinutes(gross, npt)),
            entryType,
          };
        });

        const catchUp = computeCatchUpMetrics({
          planQty: plan.qty,
          startDate: plan.start_date,
          exFactory: ord.ex_factory,
          asOfIso: asOfDate,
          plannedCumToDate,
          actualCumToDate,
          actualOnAsOfDate,
          manpower,
          shiftHours,
          targetEffPct: effPct,
          smvMin: smv,
          holidays: holidaySet,
        });

        const varianceQty = actualCumToDate - plannedCumToDate;
        const achievementPct =
          plannedCumToDate > 0 ? (actualCumToDate / plannedCumToDate) * 100 : actualCumToDate > 0 ? 100 : 0;

        return {
          planId: plan.id,
          lineId: line.id,
          lineCode: line.code,
          floorId: line.floor_id,
          orderId: ord.id,
          styleId: ord.style_id,
          buyer: ord.buyer,
          poNo: ord.po_no,
          planQty: plan.qty,
          startDate: plan.start_date,
          projectedEnd: plan.projected_end,
          exFactory: ord.ex_factory,
          isRepeat,
          smv,
          effPct,
          shiftHours,
          manpower,
          dayIndex,
          totalDays: ramp.workingDaysRequired,
          todayCurvePct,
          plannedCumToDate,
          actualCumToDate,
          actualOnAsOfDate,
          varianceQty,
          achievementPct,
          catchUp,
          scheduleRows,
        };
      })
      .filter((r): r is PlanComparisonRow => r !== null)
      .sort((a, b) => {
        const rank = (s: PlanComparisonRow['catchUp']['status']) =>
          s === 'OVERDUE' ? 0 : s === 'AT_RISK' ? 1 : s === 'BEHIND' ? 2 : s === 'ON_TRACK' ? 3 : s === 'NOT_STARTED' ? 4 : 5;
        const d = rank(a.catchUp.status) - rank(b.catchUp.status);
        if (d !== 0) return d;
        return a.exFactory.localeCompare(b.exFactory);
      });
  }, [data, asOfDate, holidaySet]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (floorFilter !== 'ALL' && r.floorId !== floorFilter) return false;
      if (statusFilter === 'AT_RISK' && r.catchUp.status !== 'AT_RISK' && r.catchUp.status !== 'OVERDUE') return false;
      if (statusFilter === 'BEHIND' && r.catchUp.status !== 'BEHIND') return false;
      if (statusFilter === 'ON_TRACK' && r.catchUp.status !== 'ON_TRACK' && r.catchUp.status !== 'NOT_STARTED') return false;
      if (statusFilter === 'COMPLETED' && r.catchUp.status !== 'COMPLETED') return false;
      if (q) {
        const hay = `${r.lineCode} ${r.styleId} ${r.buyer} ${r.poNo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, floorFilter, statusFilter, search]);

  const kpis = useMemo(() => {
    const plannedCum = filteredRows.reduce((s, r) => s + r.plannedCumToDate, 0);
    const actualCum = filteredRows.reduce((s, r) => s + r.actualCumToDate, 0);
    const variance = actualCum - plannedCum;
    const achPct = plannedCum > 0 ? (actualCum / plannedCum) * 100 : 0;
    const atRiskCount = filteredRows.filter(
      (r) => r.catchUp.status === 'AT_RISK' || r.catchUp.status === 'OVERDUE',
    ).length;
    const behindCount = filteredRows.filter((r) => r.catchUp.status === 'BEHIND').length;
    return { plannedCum, actualCum, variance, achPct, atRiskCount, behindCount };
  }, [filteredRows]);

  const selectedRow = useMemo(
    () => (selectedPlanId ? rows.find((r) => r.planId === selectedPlanId) ?? null : null),
    [rows, selectedPlanId],
  );

  const handleExport = () => {
    downloadCsv(`plan_vs_actual_catchup_${asOfDate}.csv`, [
      [
        'Line',
        'Style',
        'Buyer',
        'PO',
        'Start Date',
        'Ex-Factory',
        'Plan Qty',
        'Cum Plan (To Date)',
        'Cum Actual (To Date)',
        'Variance',
        'Achievement%',
        'Remaining Qty',
        'Rem Work Days',
        'Catch-Up Req/Day',
        'Steady Daily Cap',
        'Extra OT Hrs/Day',
        'Status',
      ],
      ...filteredRows.map((r) => [
        `Line ${r.lineCode}`,
        r.styleId,
        r.buyer,
        r.poNo,
        r.startDate,
        r.exFactory,
        r.planQty,
        r.plannedCumToDate,
        r.actualCumToDate,
        r.varianceQty,
        fmtNum(r.achievementPct),
        r.catchUp.remainingQty,
        r.catchUp.remainingWorkingDays,
        r.catchUp.requiredPerDay,
        r.catchUp.steadyDailyCap,
        r.catchUp.extraOtHoursPerDay,
        r.catchUp.status,
      ]),
    ]);
  };

  const statusBadge = (s: PlanComparisonRow['catchUp']['status']) => {
    switch (s) {
      case 'COMPLETED':
        return <StatusBadge label="Completed" tone="success" />;
      case 'OVERDUE':
        return <StatusBadge label="Overdue" tone="danger" />;
      case 'AT_RISK':
        return <StatusBadge label="OT / Risk" tone="danger" />;
      case 'BEHIND':
        return <StatusBadge label="Behind" tone="warning" />;
      case 'NOT_STARTED':
        return <StatusBadge label="Upcoming" tone="neutral" />;
      default:
        return <StatusBadge label="On Track" tone="success" />;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
            Execution Control
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Plan vs Actual &amp; Catch-Up Board
          </h2>
          <p className="text-xs text-slate-500">
            Compare ramp-up plans against logged floor output (Hourly &amp; Daily Summary) and calculate required catch-up pcs/day &amp; OT before ex-factory.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExport}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white hover:bg-[#06636D]"
        >
          <Download className="h-4 w-4" /> Export CSV
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-4 w-4 text-teal-700" />
          <span className="text-xs font-bold text-slate-700">As of:</span>
          <button
            type="button"
            onClick={() => setAsOfDate((d) => addDaysIso(d, -1))}
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            aria-label="Previous day"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="date"
            value={asOfDate}
            onChange={(e) => {
              if (e.target.value) setAsOfDate(e.target.value);
            }}
            className="min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-900"
          />
          <button
            type="button"
            onClick={() => setAsOfDate((d) => addDaysIso(d, 1))}
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            aria-label="Next day"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          {asOfDate !== TODAY_ISO && (
            <button
              type="button"
              onClick={() => setAsOfDate(TODAY_ISO)}
              className="min-h-[36px] rounded-lg bg-slate-100 px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
            >
              Today
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search style, buyer, line..."
              className="min-h-[36px] rounded-lg border border-slate-200 pl-8 pr-3 text-xs"
            />
          </div>
          <select
            value={floorFilter}
            onChange={(e) => setFloorFilter(e.target.value)}
            className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-700"
          >
            <option value="ALL">All Floors</option>
            {data.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="AT_RISK">Overdue / OT Risk</option>
            <option value="BEHIND">Behind (Recoverable)</option>
            <option value="ON_TRACK">On Track / Upcoming</option>
            <option value="COMPLETED">Completed</option>
          </select>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Cum. Planned (to date)</span>
            <Target className="h-4 w-4 text-amber-600" />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">
            {fmtInt(kpis.plannedCum)} pcs
          </div>
          <div className="mt-1 text-[11px] text-slate-500">{filteredRows.length} loaded line plan(s)</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Cum. Actual Output</span>
            <Factory className="h-4 w-4 text-teal-600" />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">
            {fmtInt(kpis.actualCum)} pcs
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-[11px]">
            <StatusBadge
              label={kpis.plannedCum > 0 ? fmtPct(kpis.achPct) : '—'}
              tone={
                kpis.plannedCum <= 0
                  ? 'neutral'
                  : achievementTone(kpis.achPct) === 'green'
                    ? 'success'
                    : achievementTone(kpis.achPct) === 'amber'
                      ? 'warning'
                      : 'danger'
              }
            />
            <span className="text-slate-500">achievement rate</span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Net Variance</span>
            {kpis.variance >= 0 ? (
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            ) : (
              <TrendingDown className="h-4 w-4 text-red-600" />
            )}
          </div>
          <div
            className={`tnum mt-2 text-2xl font-extrabold ${
              kpis.variance >= 0 ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {kpis.variance >= 0 ? '+' : ''}
            {fmtInt(kpis.variance)} pcs
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {kpis.variance >= 0 ? 'Ahead of cumulative plan' : 'Cumulative backlog to recover'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Catch-Up Alerts</span>
            <AlertTriangle className={`h-4 w-4 ${kpis.atRiskCount > 0 ? 'text-red-600' : 'text-slate-400'}`} />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">
            {kpis.atRiskCount} <span className="text-sm font-semibold text-slate-500">at risk</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {kpis.behindCount} additional plan(s) behind but recoverable
          </div>
        </div>
      </div>

      {/* Main Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">
            Line-wise Catch-Up Board ({filteredRows.length})
          </h3>
          <p className="text-[11px] text-slate-500">
            Click any row to open the day-by-day cumulative chart and OT / manpower catch-up plan.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Line / Style</th>
                <th className="px-3 py-3">Run / Ex-Factory</th>
                <th className="px-3 py-3 text-right">Day</th>
                <th className="px-3 py-3 text-right">Cum Plan</th>
                <th className="px-3 py-3 text-right">Cum Actual</th>
                <th className="px-3 py-3 text-right">Variance</th>
                <th className="px-3 py-3 text-right">Rem. Qty</th>
                <th className="px-3 py-3 text-right">Rem. Days</th>
                <th className="px-3 py-3 text-right">Catch-Up / Day</th>
                <th className="px-3 py-3 text-right">Steady Cap</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredRows.map((r) => {
                const selected = selectedPlanId === r.planId;
                const achTone = achievementTone(r.achievementPct);
                return (
                  <tr
                    key={r.planId}
                    onClick={() => setSelectedPlanId(selected ? null : r.planId)}
                    className={`cursor-pointer transition ${
                      selected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">
                        Line {r.lineCode} · <span className="text-teal-700">{r.styleId}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {r.buyer} · {r.poNo} · {fmtInt(r.planQty)} pcs
                      </div>
                    </td>
                    <td className="tnum px-3 py-3 whitespace-nowrap">
                      <div className="text-slate-700">{r.startDate}</div>
                      <div className={`text-[11px] font-semibold ${r.projectedEnd > r.exFactory ? 'text-red-600' : 'text-slate-500'}`}>
                        Ex: {r.exFactory}
                      </div>
                    </td>
                    <td className="tnum px-3 py-3 text-right">
                      <div className="font-semibold text-slate-800">
                        {r.dayIndex}/{r.totalDays}
                      </div>
                      <div className="text-[10px] text-slate-400">{r.todayCurvePct}%</div>
                    </td>
                    <td className="tnum px-3 py-3 text-right text-slate-700">
                      {fmtInt(r.plannedCumToDate)}
                    </td>
                    <td className="tnum px-3 py-3 text-right font-bold text-slate-900">
                      {fmtInt(r.actualCumToDate)}
                    </td>
                    <td className="tnum px-3 py-3 text-right">
                      <div className={`font-bold ${r.varianceQty >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                        {r.varianceQty >= 0 ? '+' : ''}
                        {fmtInt(r.varianceQty)}
                      </div>
                      <div
                        className={`text-[10px] font-semibold ${
                          r.plannedCumToDate <= 0
                            ? 'text-slate-400'
                            : achTone === 'green'
                              ? 'text-emerald-600'
                              : achTone === 'amber'
                                ? 'text-amber-600'
                                : 'text-red-600'
                        }`}
                      >
                        {r.plannedCumToDate > 0 ? fmtPct(r.achievementPct, 0) : '—'}
                      </div>
                    </td>
                    <td className="tnum px-3 py-3 text-right font-semibold text-slate-800">
                      {fmtInt(r.catchUp.remainingQty)}
                    </td>
                    <td
                      className="tnum px-3 py-3 text-right text-slate-700"
                      title={r.actualOnAsOfDate > 0 ? 'Starting tomorrow (as-of date already logged)' : 'Including as-of date'}
                    >
                      {r.catchUp.status === 'COMPLETED' ? '—' : r.catchUp.remainingWorkingDays}
                    </td>
                    <td className="tnum px-3 py-3 text-right">
                      {r.catchUp.status === 'COMPLETED' ? (
                        <span className="text-slate-300">—</span>
                      ) : r.catchUp.status === 'OVERDUE' ? (
                        <span className="font-bold text-red-600">Overdue</span>
                      ) : (
                        <div>
                          <div className={`font-bold ${r.catchUp.gapPerDay > 0 ? 'text-red-600' : 'text-slate-900'}`}>
                            {fmtInt(r.catchUp.requiredPerDay)}
                          </div>
                          {r.catchUp.extraOtHoursPerDay > 0 && (
                            <div className="text-[10px] font-semibold text-red-600">
                              +{r.catchUp.extraOtHoursPerDay}h OT/d
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="tnum px-3 py-3 text-right text-slate-600">
                      {fmtInt(r.catchUp.steadyDailyCap)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{statusBadge(r.catchUp.status)}</td>
                  </tr>
                );
              })}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-400">
                    No loaded line plans match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Plan Drilldown */}
      {selectedRow && (
        <PlanDrilldownPanel
          row={selectedRow}
          asOfDate={asOfDate}
          onClose={() => setSelectedPlanId(null)}
          onJumpToFloor={onNavigate ? () => onNavigate('floor') : undefined}
        />
      )}
    </div>
  );
};
