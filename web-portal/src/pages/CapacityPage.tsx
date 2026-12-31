import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Calculator, Calendar, Clock, Gauge, Layers, TrendingUp } from 'lucide-react';
import type { EfficiencyBasis, ErpDataset } from '../types/erp';
import {
  DEFAULT_COT_CAP_MIN,
  calculateRampUp,
  capacityStatus,
  capacityUtilizationPct,
  computeMonthlyFactoryCapacity,
  dailyTarget,
  effectiveManpower,
  fmtInt,
  fmtNum,
  fmtPct,
  formatMonthLabel,
  lineFeedingTimeMinutes,
  monthKeyFromIso,
  netDailyCapacity,
  peakPlanEffByTier,
  requiredMinutes,
  resolveNewStyleFirstDay,
  standardPeakPlanEffPct,
  standardPlanningLadder,
} from '../lib/ieFormulas';
import { StatusBadge } from '../components/StatusBadge';
import { PastelKpiCard } from '../components/PastelKpiCard';
import { TODAY_ISO } from '../data/seedData';

export const CapacityPage: React.FC<{
  data: ErpDataset;
  efficiencyBasis?: EfficiencyBasis;
  cotCapMin?: number;
  onAllocateOrder?: (orderId: string) => void;
}> = ({
  data,
  efficiencyBasis = 'HELPER_INCLUSIVE',
  cotCapMin = DEFAULT_COT_CAP_MIN,
  onAllocateOrder,
}) => {
  const fmtHours = (n: number, decimals = 1) =>
    n.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  // Planning horizon & factory budget assumptions (working days & hours come from actual calendar & shifts)
  const [horizonMonths, setHorizonMonths] = useState(3);
  const [absenteeismPct, setAbsenteeismPct] = useState(5);
  const [budgetEffPct, setBudgetEffPct] = useState(55);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);

  // Interactive Planning Standards & Ladder Simulator
  const [simManpower, setSimManpower] = useState(35);
  const [simHours, setSimHours] = useState(10);
  const [simSmv, setSimSmv] = useState(14.0);
  const [simQty, setSimQty] = useState(12000);
  const [simIsRepeat, setSimIsRepeat] = useState(false);
  const [simEasyToCritical, setSimEasyToCritical] = useState(false);
  const [simPrevBalance, setSimPrevBalance] = useState(650);
  const [simPrevDayOut, setSimPrevDayOut] = useState(800);

  const holidaySet = useMemo(() => new Set(data.holidays.map((h) => h.date)), [data.holidays]);

  const activeShift = useMemo(
    () => data.shifts.find((s) => s.active) ?? data.shifts[0] ?? null,
    [data.shifts],
  );
  const defaultShiftHours = activeShift?.net_hours ?? 10;

  const activeLines = useMemo(() => data.lines.filter((l) => l.active), [data.lines]);
  const totalCadreMo = useMemo(
    () => activeLines.reduce((s, l) => s + effectiveManpower(l.std_operators, l.std_helpers, efficiencyBasis), 0),
    [activeLines, efficiencyBasis],
  );

  // Build real planned sewing inputs for non-completed orders
  const capacityPlanInputs = useMemo(() => {
    const lineMap = new Map(data.lines.map((l) => [l.id, l]));
    const orderMap = new Map(data.orders.map((o) => [o.id, o]));
    const stdById = new Map(data.standards.map((s) => [s.id, s]));
    const shiftById = new Map(data.shifts.map((s) => [s.id, s]));

    return data.plans
      .map((pl) => {
        const ord = orderMap.get(pl.order_style_id);
        if (!ord || ord.status === 'Completed') return null;
        const line = lineMap.get(pl.line_id);
        if (!line) return null;
        const std =
          stdById.get(pl.standard_id) ??
          data.standards.find((s) => s.order_style_id === ord.id);
        const smv = std?.smv ?? 0;
        if (smv <= 0 || pl.qty <= 0) return null;
        const shiftHours = shiftById.get(pl.shift_id)?.net_hours ?? defaultShiftHours;
        const targetEffPct = peakPlanEffByTier(ord.complexity, smv);
        const learningCurve = standardPlanningLadder(smv, Boolean(pl.is_repeat_style));
        return {
          id: pl.id,
          lineId: pl.line_id,
          lineCode: line.code,
          orderStyleId: ord.id,
          styleCode: ord.style_id,
          buyer: ord.buyer,
          startDateIso: pl.start_date,
          qty: pl.qty,
          smvMin: smv,
          targetEffPct,
          shiftHours,
          learningCurve,
          feedingTimeMin: pl.feeding_time_min ?? 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [data.lines, data.orders, data.plans, data.shifts, data.standards, defaultShiftHours]);

  const monthlyRows = useMemo(
    () =>
      computeMonthlyFactoryCapacity({
        lines: data.lines.map((l) => ({
          id: l.id,
          code: l.code,
          stdOperators: l.std_operators,
          stdHelpers: l.std_helpers,
          active: l.active,
        })),
        defaultShiftHours,
        absenteeismPct,
        efficiencyPct: budgetEffPct,
        holidays: holidaySet,
        asOfIso: TODAY_ISO,
        horizonMonths,
        plans: capacityPlanInputs,
        efficiencyBasis,
      }),
    [
      data.lines,
      defaultShiftHours,
      absenteeismPct,
      budgetEffPct,
      holidaySet,
      horizonMonths,
      capacityPlanInputs,
      efficiencyBasis,
    ],
  );

  // Unallocated active orders (not yet assigned to sewing lines -> no planned sewing dates yet)
  const unallocatedOrders = useMemo(() => {
    const allocByOrder = new Map<string, number>();
    data.plans.forEach((pl) => {
      allocByOrder.set(pl.order_style_id, (allocByOrder.get(pl.order_style_id) ?? 0) + pl.qty);
    });
    return data.orders
      .filter((o) => o.status !== 'Completed')
      .map((o) => {
        const allocatedQty = allocByOrder.get(o.id) ?? 0;
        const unallocatedQty = Math.max(0, o.qty - allocatedQty);
        const std = data.standards.find((s) => s.order_style_id === o.id);
        const smv = std?.smv ?? 0;
        const reqHours = smv > 0 ? requiredMinutes(unallocatedQty, smv) / 60 : 0;
        return {
          order: o,
          allocatedQty,
          unallocatedQty,
          smv,
          reqHours,
          exFactoryMonth: formatMonthLabel(monthKeyFromIso(o.ex_factory)),
        };
      })
      .filter((item) => item.unallocatedQty > 0);
  }, [data.orders, data.plans, data.standards]);

  const totalWorkingDays = monthlyRows.reduce((s, r) => s + r.workingDays, 0);
  const totalMoHours = monthlyRows.reduce((s, r) => s + r.grossMoHours, 0);
  const totalNetCapHours = monthlyRows.reduce((s, r) => s + r.netCapacityHours, 0);
  const totalBookedHours = monthlyRows.reduce((s, r) => s + r.bookedHours, 0);
  const totalUnallocatedHours = unallocatedOrders.reduce((s, u) => s + u.reqHours, 0);
  const overallUtil = capacityUtilizationPct(totalBookedHours, totalNetCapHours);
  const overallCapStatus = capacityStatus(overallUtil);
  const hasCapacity = totalNetCapHours > 0;

  const focusedMonth = useMemo(() => {
    if (selectedMonthKey) {
      return monthlyRows.find((r) => r.monthKey === selectedMonthKey) ?? monthlyRows[0] ?? null;
    }
    return monthlyRows.find((r) => r.bookings.length > 0) ?? monthlyRows[0] ?? null;
  }, [monthlyRows, selectedMonthKey]);

  // Simulator calculations using exact Production & Planning Department Standards
  const peakEff = standardPeakPlanEffPct(simSmv);
  const ladder = standardPlanningLadder(simSmv, simIsRepeat);
  const target100Pct = dailyTarget(simManpower, simHours, 100, 100, simSmv);
  const peakPlanTarget = dailyTarget(simManpower, simHours, peakEff, 100, simSmv);
  const feedingMin = lineFeedingTimeMinutes(simSmv, simEasyToCritical, cotCapMin);
  const firstDayResolution = resolveNewStyleFirstDay({
    plannedStartIso: TODAY_ISO,
    previousOrderBalanceQty: simPrevBalance,
    previousOrderDailyOutput: simPrevDayOut,
    holidays: holidaySet,
  });
  const simRamp = calculateRampUp({
    orderQty: simQty,
    manpower: simManpower,
    workingHours: simHours,
    targetEffPct: peakEff,
    smvMin: simSmv,
    learningCurve: ladder,
    startDate: firstDayResolution.effectiveStartIso,
    holidays: holidaySet,
    feedingTimeMin: Math.round(feedingMin),
  });

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
          Calendar-Driven Factory Capacity &amp; Booking
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Capacity &amp; Booking Planner</h2>
        <p className="text-xs text-slate-500">
          Unified factory capacity calculated from actual active lines ({activeLines.length}), direct manpower ({totalCadreMo} M), active shift ({defaultShiftHours}h), and working calendar (Fridays &amp; holidays excluded). Orders are booked into months strictly by planned sewing dates.
        </p>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <PastelKpiCard
          title={`Gross MO Hours (${monthlyRows.length}M)`}
          value={
            <span className="whitespace-nowrap text-[19px] sm:text-[21px] 2xl:text-[24px]">
              {hasCapacity ? `${fmtInt(totalMoHours)} hrs` : 'No data'}
            </span>
          }
          subtitle={
            hasCapacity
              ? `${activeLines.length} lines · ${totalCadreMo} M × ${totalWorkingDays} wd × ${defaultShiftHours}h`
              : 'No active lines configured'
          }
          icon={<Clock className="h-5 w-5" />}
          tone="teal"
        />

        <PastelKpiCard
          title="Net Factory Capacity"
          value={
            <span className="whitespace-nowrap text-[19px] sm:text-[21px] 2xl:text-[24px]">
              {hasCapacity ? `${fmtInt(totalNetCapHours)} hrs` : 'No data'}
            </span>
          }
          subtitle={`Calendar-based · ${absenteeismPct}% Ab% · ${budgetEffPct}% Eff`}
          icon={<Layers className="h-5 w-5" />}
          tone="emerald"
        />

        <PastelKpiCard
          title="Planned Sewing Booked"
          value={
            <span className="whitespace-nowrap text-[19px] sm:text-[21px] 2xl:text-[24px]">
              {hasCapacity ? `${fmtInt(totalBookedHours)} hrs` : 'No data'}
            </span>
          }
          subtitle={
            hasCapacity
              ? `Open: ${fmtInt(Math.max(0, totalNetCapHours - totalBookedHours))} hrs · Unalloc: ${fmtInt(totalUnallocatedHours)} hrs`
              : 'No active capacity'
          }
          icon={<TrendingUp className="h-5 w-5" />}
          tone="indigo"
        />

        <PastelKpiCard
          title="Booked Utilization"
          value={
            <span className="whitespace-nowrap text-[19px] sm:text-[21px] 2xl:text-[24px]">
              {hasCapacity ? fmtPct(overallUtil) : 'No data'}
            </span>
          }
          badge={
            !hasCapacity
              ? { label: 'No data', tone: 'neutral' }
              : {
                  label:
                    overallCapStatus === 'OVERBOOKED'
                      ? '▲ Overbooked'
                      : overallCapStatus === 'HIGH'
                        ? '● High Load'
                        : '● Open',
                  tone:
                    overallCapStatus === 'OVERBOOKED'
                      ? 'danger'
                      : overallCapStatus === 'HIGH'
                        ? 'warning'
                        : 'success',
                }
          }
          icon={<Gauge className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      {/* Monthly Factory Capacity & Planned Sewing Bookings Table (NO fixed 3-group product split) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Calendar className="h-4 w-4 text-teal-600" />
              Monthly Factory Capacity &amp; Planned Sewing Bookings
            </h3>
            <p className="text-xs text-slate-500">
              Actual working days per month (Fridays &amp; {data.holidays.length} holiday(s) excluded) · Unified line pool (no fixed 3-group split) · Click a month to inspect booked orders.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Horizon</span>
              <select
                value={horizonMonths}
                onChange={(e) => setHorizonMonths(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold"
              >
                <option value={2}>2 Months</option>
                <option value={3}>3 Months</option>
                <option value={4}>4 Months</option>
                <option value={6}>6 Months</option>
              </select>
            </label>
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700">
              Shift: {activeShift?.name ?? 'Default'} ({defaultShiftHours}h)
            </span>
            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Ab%</span>
              <input
                type="number"
                min={0}
                max={30}
                value={absenteeismPct}
                onChange={(e) => setAbsenteeismPct(Number(e.target.value))}
                className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-center font-semibold"
              />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Eff%</span>
              <input
                type="number"
                min={20}
                max={90}
                value={budgetEffPct}
                onChange={(e) => setBudgetEffPct(Number(e.target.value))}
                className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-center font-semibold"
              />
            </label>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="whitespace-nowrap px-3.5 py-3">Month</th>
                <th className="whitespace-nowrap px-3.5 py-3">Working Calendar</th>
                <th className="whitespace-nowrap px-3.5 py-3">Lines · Manpower</th>
                <th className="whitespace-nowrap px-3.5 py-3">Net Capacity (Hrs)</th>
                <th className="whitespace-nowrap px-3.5 py-3">Planned Booked</th>
                <th className="whitespace-nowrap px-3.5 py-3">Open (Hrs)</th>
                <th className="whitespace-nowrap px-3.5 py-3">O/Booked</th>
                <th className="whitespace-nowrap px-3.5 py-3">Utilization</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthlyRows.map((row) => {
                const isSelected = focusedMonth?.monthKey === row.monthKey;
                return (
                  <tr
                    key={row.monthKey}
                    onClick={() => setSelectedMonthKey(row.monthKey)}
                    className={`cursor-pointer transition-colors ${isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'}`}
                  >
                    <td className="whitespace-nowrap px-3.5 py-3 font-bold text-slate-900">
                      <div>{row.label}</div>
                      <div className="text-[10px] font-normal text-slate-500">
                        {row.bookings.length} planned order(s)
                      </div>
                    </td>
                    <td className="tnum whitespace-nowrap px-3.5 py-3 text-slate-700">
                      <span className="font-bold text-slate-900">{row.workingDays} wd</span>
                      <span className="ml-1.5 text-[11px] text-slate-500">
                        ({row.fridays} Fri{row.holidays > 0 ? ` · ${row.holidays} hol` : ''})
                      </span>
                    </td>
                    <td className="tnum whitespace-nowrap px-3.5 py-3 text-slate-700">
                      {row.activeLines} lines · <strong>{row.totalManpower} M</strong> × {row.shiftHours}h
                    </td>
                    <td className="tnum whitespace-nowrap px-3.5 py-3 font-semibold text-cyan-800">
                      {row.netCapacityHours > 0 ? `${fmtInt(row.netCapacityHours)} hrs` : 'No data'}
                    </td>
                    <td className="tnum whitespace-nowrap px-3.5 py-3">
                      <div className="font-semibold text-emerald-700">{fmtInt(row.bookedHours)} hrs</div>
                      <div className="text-[10px] text-slate-500">{fmtInt(row.bookedPcs)} pcs</div>
                    </td>
                    <td className="tnum whitespace-nowrap px-3.5 py-3 text-slate-700">{fmtInt(row.openHours)}</td>
                    <td className={`tnum whitespace-nowrap px-3.5 py-3 font-bold ${row.overbookedHours > 0 ? 'text-red-600' : 'text-slate-400'}`}>
                      {fmtInt(row.overbookedHours)}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-3">
                      {row.netCapacityHours <= 0 ? (
                        <StatusBadge label="No data" tone="neutral" />
                      ) : (
                        <StatusBadge
                          label={`${fmtPct(row.utilizationPct)} · ${row.status === 'OVERBOOKED' ? 'Overbooked' : row.status === 'HIGH' ? 'High' : 'Open'}`}
                          tone={row.status === 'OVERBOOKED' ? 'danger' : row.status === 'HIGH' ? 'warning' : 'success'}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Selected Month Planned Sewing Date Breakdown */}
        {focusedMonth && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-slate-900">
                Planned Sewing Orders in {focusedMonth.label} ({focusedMonth.bookings.length})
              </h4>
              <span className="tnum text-[11px] text-slate-600">
                Booked {fmtInt(focusedMonth.bookedHours)} / {fmtInt(focusedMonth.netCapacityHours)} hrs ({fmtInt(focusedMonth.bookedPcs)} pcs)
              </span>
            </div>
            {focusedMonth.bookings.length === 0 ? (
              <p className="text-xs text-slate-500">
                No sewing plans scheduled in {focusedMonth.label}. Allocate approved styles in Line Loading Gantt to book monthly capacity.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {focusedMonth.bookings.map((b) => (
                  <div
                    key={`${b.planId}-${focusedMonth.monthKey}`}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        {b.styleCode} <span className="font-normal text-slate-500">· Line {b.lineCode}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {b.buyer} · Sew {b.firstSewDate} → {b.lastSewDate} ({b.workingDaysInMonth} wd)
                      </div>
                    </div>
                    <div className="tnum text-right">
                      <div className="font-bold text-teal-700">{fmtHours(b.bookedHours, 1)} h</div>
                      <div className="text-[10px] text-slate-500">{fmtInt(b.bookedPcs)} pcs</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Unallocated Active Demand (no planned sewing dates yet) */}
      {unallocatedOrders.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Unallocated Orders — No Planned Sewing Dates Yet ({unallocatedOrders.length})
              </h3>
              <p className="text-xs text-slate-600">
                These orders are excluded from monthly booked hours until allocated to a sewing line in Line Loading Gantt.
              </p>
            </div>
            <div className="tnum rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs font-bold text-amber-800">
              Unallocated Load: {fmtInt(totalUnallocatedHours)} hrs
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-amber-200/80 bg-white/70 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="whitespace-nowrap px-3 py-2">Style / Buyer</th>
                  <th className="whitespace-nowrap px-3 py-2">Ex-Factory</th>
                  <th className="whitespace-nowrap px-3 py-2">Unallocated Qty</th>
                  <th className="whitespace-nowrap px-3 py-2">SMV</th>
                  <th className="whitespace-nowrap px-3 py-2">Required Hours</th>
                  {onAllocateOrder && <th className="whitespace-nowrap px-3 py-2 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-100">
                {unallocatedOrders.map(({ order, unallocatedQty, smv, reqHours, exFactoryMonth }) => (
                  <tr key={order.id} className="bg-white/60">
                    <td className="whitespace-nowrap px-3 py-2 font-bold text-slate-900">
                      {order.style_id} <span className="font-normal text-slate-500">· {order.buyer}</span>
                    </td>
                    <td className="tnum whitespace-nowrap px-3 py-2 text-slate-700">
                      {order.ex_factory} <span className="text-[11px] text-slate-500">({exFactoryMonth})</span>
                    </td>
                    <td className="tnum whitespace-nowrap px-3 py-2 font-semibold text-slate-800">
                      {fmtInt(unallocatedQty)} / {fmtInt(order.qty)} pcs
                    </td>
                    <td className="tnum whitespace-nowrap px-3 py-2 text-slate-700">
                      {smv > 0 ? `${fmtNum(smv, 2)} m` : <span className="text-slate-400">No SMV</span>}
                    </td>
                    <td className="tnum whitespace-nowrap px-3 py-2 font-bold text-amber-800">
                      {smv > 0 ? `${fmtHours(reqHours, 1)} hrs` : 'No data'}
                    </td>
                    {onAllocateOrder && (
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => onAllocateOrder(order.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-800 transition-colors hover:bg-teal-600 hover:text-white"
                        >
                          Allocate
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Interactive Planning Standards Calculator */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3">
          <div className="mb-4 flex items-start gap-2">
            <Calculator className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">Production &amp; Planning Standards Simulator</h3>
                <span className="inline-flex items-center whitespace-nowrap rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600">
                  Sandbox Calculator
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Standalone what-if tool (independent of live orders above). Auto-applies Peak Plan Eff% (65%/55%/50%), New vs Repeat Ladder, 75% WIP Rule &amp; Line Feeding Time.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <label className="block">
              <span className="font-semibold text-slate-700">Direct Manpower (M)</span>
              <input type="number" min={1} value={simManpower} onChange={(e) => setSimManpower(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Shift Hours</span>
              <input type="number" min={1} max={14} value={simHours} onChange={(e) => setSimHours(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Style SMV (min)</span>
              <input type="number" step="0.5" min={1} value={simSmv} onChange={(e) => setSimSmv(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Order Qty (pcs)</span>
              <input type="number" min={1} value={simQty} onChange={(e) => setSimQty(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>

            <label className="col-span-2 block">
              <span className="font-semibold text-slate-700">Prev. Order Balance in Line (pcs)</span>
              <input type="number" min={0} value={simPrevBalance} onChange={(e) => setSimPrevBalance(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="col-span-2 block">
              <span className="font-semibold text-slate-700">Prev. Order Daily Output (pcs)</span>
              <input type="number" min={1} value={simPrevDayOut} onChange={(e) => setSimPrevDayOut(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
          </div>

          <div className="mt-4 flex flex-wrap gap-4 text-xs">
            <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
              <input type="checkbox" checked={simIsRepeat} onChange={(e) => setSimIsRepeat(e.target.checked)} className="h-4 w-4 accent-[#087F8C]" />
              Repeat Style on same line within 6 weeks
            </label>
            <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
              <input type="checkbox" checked={simEasyToCritical} onChange={(e) => setSimEasyToCritical(e.target.checked)} className="h-4 w-4 accent-[#D97706]" />
              Easy → Critical Changeover (+20% setup time)
            </label>
          </div>

          {/* Dark Output Banner */}
          <div className="mt-5 rounded-xl bg-[#162238] p-4 text-white">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400">100% Target</div>
                <div className="tnum mt-1 text-lg font-extrabold">{fmtInt(target100Pct)} pcs</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-cyan-300">Peak Plan ({peakEff}%)</div>
                <div className="tnum mt-1 text-lg font-extrabold text-cyan-300">{fmtInt(peakPlanTarget)} pcs</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-amber-300">Line Feeding Time</div>
                <div className="tnum mt-1 text-lg font-extrabold text-amber-300">{fmtNum(feedingMin, 0)} min</div>
                <div className="text-[10px] text-slate-300">{fmtNum(feedingMin / 60, 1)} hrs</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-emerald-300">Run Duration</div>
                <div className="tnum mt-1 text-lg font-extrabold text-emerald-300">{simRamp.workingDaysRequired} wd</div>
                <div className="text-[10px] text-slate-300">Ends {simRamp.projectedEndDate}</div>
              </div>
            </div>

            <div className="mt-3 border-t border-white/10 pt-3 text-[11px] text-slate-200">
              <strong>75% WIP First-Day Rule:</strong> Prev balance is{' '}
              <span className="tnum font-bold tracking-normal">{fmtPct(firstDayResolution.balancePctOfDay)}</span> of daily output →{' '}
              {firstDayResolution.shiftedToNextDay ? (
                <span className="font-bold text-amber-300">
                  Shifted Day 1 to Next Working Day ({firstDayResolution.effectiveStartIso})
                </span>
              ) : (
                <span className="font-bold text-emerald-300">Starts Same Day ({firstDayResolution.effectiveStartIso})</span>
              )}
            </div>
          </div>
        </div>

        {/* Ladder Breakdown Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <h3 className="text-sm font-bold text-slate-900">
            {simIsRepeat ? 'Repeat Style Ladder (≤6 wks)' : 'New Style Planning Ladder'}
          </h3>
          <p className="mb-3 text-xs text-slate-500">
            Calculated as % of Peak Plan Target ({fmtInt(peakPlanTarget)} pcs @ {peakEff}% Eff)
          </p>

          <div className="space-y-2">
            {ladder.map((pct, idx) => {
              const schedDay = simRamp.schedule[idx];
              const deductedMin = schedDay?.feedingUsedMin ?? 0;
              const pcs = schedDay
                ? schedDay.plannedPcs
                : dailyTarget(simManpower, simHours, peakEff, pct, simSmv);
              const isLast = idx === ladder.length - 1;
              return (
                <div key={idx} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs">
                  <div>
                    <span className="font-bold text-slate-900">Day {idx + 1}{isLast ? '+' : ''}</span>
                    <span className="ml-2 text-slate-500">({pct}% of Peak Plan)</span>
                    {deductedMin > 0 && (
                      <span className="ml-2 text-[10px] font-semibold text-amber-700">
                        −{fmtNum(deductedMin, 0)}m COT ({fmtNum((schedDay?.availableMin ?? 0) / 60, 1)}h sew)
                      </span>
                    )}
                  </div>
                  <div className="tnum font-extrabold text-[#087F8C]">{fmtInt(pcs)} pcs/day</div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
            <div className="font-bold text-slate-800">Net Daily Capacity</div>
            <div className="tnum mt-0.5">
              {fmtInt(netDailyCapacity(simManpower, simHours, peakEff))} min/day · Required: {fmtInt(requiredMinutes(simQty, simSmv))} min
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
