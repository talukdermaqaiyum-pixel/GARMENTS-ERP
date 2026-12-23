import React, { useMemo, useState } from 'react';
import { Calculator, Clock, Gauge, Layers, TrendingUp } from 'lucide-react';
import type { ErpDataset } from '../types/erp';
import {
  calculateRampUp,
  capacityStatus,
  capacityUtilizationPct,
  dailyTarget,
  directManpower,
  fmtInt,
  fmtNum,
  fmtPct,
  lineFeedingTimeMinutes,
  monthlyBudgetCapacityHours,
  netDailyCapacity,
  requiredMinutes,
  resolveNewStyleFirstDay,
  standardPeakPlanEffPct,
  standardPlanningLadder,
} from '../lib/ieFormulas';
import { StatusBadge } from '../components/StatusBadge';
import { TODAY_ISO } from '../data/seedData';

export const CapacityPage: React.FC<{ data: ErpDataset }> = ({ data }) => {
  // Monthly Capacity Budget (inspired by factory capacity budget & plan.xls)
  const [horizonMonths, setHorizonMonths] = useState(1);
  const [workingDays, setWorkingDays] = useState(26);
  const [hoursPerDay, setHoursPerDay] = useState(10);
  const [absenteeismPct, setAbsenteeismPct] = useState(5);
  const [budgetEffPct, setBudgetEffPct] = useState(55);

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

  const producedByOrder = useMemo(() => {
    const map = new Map<string, number>();
    data.production.forEach((p) => {
      map.set(p.order_style_id, (map.get(p.order_style_id) ?? 0) + p.good_qty);
    });
    return map;
  }, [data.production]);

  const totalCadreMo = useMemo(
    () => data.lines.filter((l) => l.active).reduce((s, l) => s + directManpower(l.std_operators, l.std_helpers), 0),
    [data.lines],
  );
  const totalMoHours = totalCadreMo * workingDays * hoursPerDay * horizonMonths;
  const budgetNetCapHours = monthlyBudgetCapacityHours(totalMoHours, absenteeismPct, budgetEffPct);

  // Product complexity buckets matching factory capacity budget sheet (Basic 12m, Semi-Critical 17m, Critical 25m)
  // Excludes Completed orders and counts remaining qty (order qty - already produced good qty).
  const complexityBreakdown = useMemo(() => {
    const tiers = [
      { key: 'BASIC' as const, label: 'Basic (5-Pkt / Polo)', refSmv: 12, share: 0.30 },
      { key: 'SEMI_CRITICAL' as const, label: 'Semi-Critical (Shirt / Chino)', refSmv: 17, share: 0.38 },
      { key: 'CRITICAL' as const, label: 'Critical (Cargo / Multi-Op)', refSmv: 25, share: 0.32 },
    ];
    const activeOrders = data.orders.filter((o) => o.status !== 'Completed');
    return tiers.map((t) => {
      const capHrs = budgetNetCapHours * t.share;
      const tierOrders = activeOrders.filter((o) => o.complexity === t.key);
      const filledHrs = tierOrders.reduce((s, o) => {
        const remaining = Math.max(0, o.qty - (producedByOrder.get(o.id) ?? 0));
        const smv = data.standards.find((st) => st.order_style_id === o.id)?.smv ?? t.refSmv;
        return s + requiredMinutes(remaining, smv) / 60;
      }, 0);
      const openHrs = Math.max(0, capHrs - filledHrs);
      const overHrs = Math.max(0, filledHrs - capHrs);
      const capPcs = Math.floor((capHrs * 60) / t.refSmv);
      const filledPcs = tierOrders.reduce((s, o) => s + Math.max(0, o.qty - (producedByOrder.get(o.id) ?? 0)), 0);
      const util = capacityUtilizationPct(filledHrs, capHrs);
      return { ...t, capHrs, filledHrs, openHrs, overHrs, capPcs, filledPcs, util };
    });
  }, [budgetNetCapHours, data.orders, data.standards, producedByOrder]);

  const totalFilledHrs = complexityBreakdown.reduce((s, b) => s + b.filledHrs, 0);
  const overallUtil = capacityUtilizationPct(totalFilledHrs, budgetNetCapHours);
  const overallCapStatus = capacityStatus(overallUtil);

  // Simulator calculations using exact Production & Planning Department Standards
  const peakEff = standardPeakPlanEffPct(simSmv);
  const ladder = standardPlanningLadder(simSmv, simIsRepeat);
  const target100Pct = dailyTarget(simManpower, simHours, 100, 100, simSmv);
  const peakPlanTarget = dailyTarget(simManpower, simHours, peakEff, 100, simSmv);
  const feedingMin = lineFeedingTimeMinutes(simSmv, simEasyToCritical);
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
  });

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
          Capacity Budget &amp; Planning Standards
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Capacity &amp; Booking Planner</h2>
        <p className="text-xs text-slate-500">
          Absenteeism-adjusted monthly capacity budget (MO Hrs × (1 − Ab%) × Eff%) + Peak Plan Efficiency &amp; New/Repeat Style Ladder engine.
        </p>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Gross MO Hours ({horizonMonths}M)</span>
            <Clock className="h-4 w-4 text-teal-600" />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">{fmtInt(totalMoHours)} hrs</div>
          <div className="mt-1 text-[11px] text-slate-500">
            {totalCadreMo} Cadre M × {workingDays}d × {hoursPerDay}h × {horizonMonths}m
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Net Budget Capacity</span>
            <Layers className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-emerald-700">{fmtInt(budgetNetCapHours)} hrs</div>
          <div className="mt-1 text-[11px] text-slate-500">
            After {absenteeismPct}% Ab% &amp; {budgetEffPct}% Budget Eff
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Booked / Filled Hours</span>
            <TrendingUp className="h-4 w-4 text-blue-600" />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">{fmtInt(totalFilledHrs)} hrs</div>
          <div className="mt-1 text-[11px] text-slate-500">
            Open: {fmtInt(Math.max(0, budgetNetCapHours - totalFilledHrs))} hrs
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Booking Utilization</span>
            <Gauge className="h-4 w-4 text-amber-600" />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">{fmtPct(overallUtil)}</div>
          <div className="mt-1.5">
            <StatusBadge
              label={overallCapStatus === 'OVERBOOKED' ? 'Overbooked (>100%)' : overallCapStatus === 'HIGH' ? 'High Load (85-100%)' : 'Open Capacity (<85%)'}
              tone={overallCapStatus === 'OVERBOOKED' ? 'danger' : overallCapStatus === 'HIGH' ? 'warning' : 'success'}
            />
          </div>
        </div>
      </div>

      {/* Monthly Capacity Budget Controls & Product-Mix Matrix */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Capacity Budget by Product Complexity</h3>
            <p className="text-xs text-slate-500">
              Remaining demand only (excludes Completed orders &amp; produced qty) · MO Hours × (1 − Ab%) × Eff%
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
                <option value={1}>1 Month</option>
                <option value={2}>2 Months</option>
                <option value={3}>3 Months</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Days/Mo</span>
              <input type="number" min={1} max={31} value={workingDays} onChange={(e) => setWorkingDays(Number(e.target.value))} className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-center font-semibold" />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Hrs/Day</span>
              <input type="number" min={1} max={14} value={hoursPerDay} onChange={(e) => setHoursPerDay(Number(e.target.value))} className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-center font-semibold" />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Ab%</span>
              <input type="number" min={0} max={30} value={absenteeismPct} onChange={(e) => setAbsenteeismPct(Number(e.target.value))} className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-center font-semibold" />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-600">Budget Eff%</span>
              <input type="number" min={20} max={90} value={budgetEffPct} onChange={(e) => setBudgetEffPct(Number(e.target.value))} className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-center font-semibold" />
            </label>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Product Group (Ref SMV)</th>
                <th className="px-4 py-3">Capacity (Hrs)</th>
                <th className="px-4 py-3">Filled (Hrs)</th>
                <th className="px-4 py-3">Open (Hrs)</th>
                <th className="px-4 py-3">O/Booked (Hrs)</th>
                <th className="px-4 py-3">Cap / Filled (Pcs)</th>
                <th className="px-4 py-3">Booking Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {complexityBreakdown.map((b) => {
                const st = capacityStatus(b.util);
                return (
                  <tr key={b.key} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-bold text-slate-900">
                      {b.label} <span className="font-mono text-[11px] text-slate-500">({b.refSmv}m)</span>
                    </td>
                    <td className="tnum px-4 py-3 font-semibold text-cyan-800">{fmtInt(b.capHrs)}</td>
                    <td className="tnum px-4 py-3 font-semibold text-emerald-700">{fmtInt(b.filledHrs)}</td>
                    <td className="tnum px-4 py-3 text-slate-700">{fmtInt(b.openHrs)}</td>
                    <td className={`tnum px-4 py-3 font-bold ${b.overHrs > 0 ? 'text-red-600' : 'text-slate-400'}`}>
                      {fmtInt(b.overHrs)}
                    </td>
                    <td className="tnum px-4 py-3 text-slate-700">
                      {fmtInt(b.capPcs)} / <strong>{fmtInt(b.filledPcs)}</strong>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={`${fmtPct(b.util)} · ${st === 'OVERBOOKED' ? 'Overbooked' : st === 'HIGH' ? 'High' : 'Open'}`}
                        tone={st === 'OVERBOOKED' ? 'danger' : st === 'HIGH' ? 'warning' : 'success'}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Planning Standards Calculator */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3">
          <div className="mb-4 flex items-center gap-2">
            <Calculator className="h-4 w-4 text-teal-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Production &amp; Planning Standards Simulator</h3>
              <p className="text-xs text-slate-500">
                Auto-applies Peak Plan Eff% (65%/55%/50%), New vs Repeat Ladder, 75% WIP Rule &amp; Line Feeding Time.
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
              <span className="font-mono font-bold">{fmtPct(firstDayResolution.balancePctOfDay)}</span> of daily output →{' '}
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
              const pcs = dailyTarget(simManpower, simHours, peakEff, pct, simSmv);
              const isLast = idx === ladder.length - 1;
              return (
                <div key={idx} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs">
                  <div>
                    <span className="font-bold text-slate-900">Day {idx + 1}{isLast ? '+' : ''}</span>
                    <span className="ml-2 text-slate-500">({pct}% of Peak Plan)</span>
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
