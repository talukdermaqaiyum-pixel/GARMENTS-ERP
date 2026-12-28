import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Factory, X } from 'lucide-react';
import type { CatchUpMetrics } from '../lib/ieFormulas';
import { fmtInt, fmtPct } from '../lib/ieFormulas';
import { StatusBadge } from './StatusBadge';

export interface DrilldownDayRow {
  day: number;
  date: string;
  curvePct: number;
  plannedPcs: number;
  actualPcs: number;
  dailyVariance: number;
  cumPlan: number;
  cumActual: number;
  netEffPct: number;
  entryType: 'DAILY' | 'HOURLY' | 'MIXED' | 'NONE';
}

export interface PlanComparisonRow {
  planId: string;
  lineId: string;
  lineCode: string;
  floorId: string;
  orderId: string;
  styleId: string;
  buyer: string;
  poNo: string;
  planQty: number;
  startDate: string;
  projectedEnd: string;
  exFactory: string;
  isRepeat: boolean;
  smv: number;
  effPct: number;
  shiftHours: number;
  manpower: number;
  dayIndex: number;
  totalDays: number;
  todayCurvePct: number;
  plannedCumToDate: number;
  actualCumToDate: number;
  actualOnAsOfDate: number;
  varianceQty: number;
  achievementPct: number;
  catchUp: CatchUpMetrics;
  scheduleRows: DrilldownDayRow[];
}

interface Props {
  row: PlanComparisonRow;
  asOfDate: string;
  onClose: () => void;
  onJumpToFloor?: () => void;
}

export const PlanDrilldownPanel: React.FC<Props> = ({ row, asOfDate, onClose, onJumpToFloor }) => {
  const chartData = row.scheduleRows.map((d) => ({
    label: `D${d.day} (${d.date.slice(5)})`,
    date: d.date,
    plannedPcs: d.plannedPcs,
    actualPcs: d.actualPcs,
    cumPlan: d.cumPlan,
    cumActual: d.date <= asOfDate || d.actualPcs > 0 ? d.cumActual : null,
  }));

  const extraOperatorsEst =
    row.catchUp.gapPerDay > 0 && row.catchUp.steadyDailyCap > 0
      ? Math.ceil((row.catchUp.gapPerDay / row.catchUp.steadyDailyCap) * row.manpower)
      : 0;

  return (
    <div className="space-y-4 rounded-2xl border border-teal-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-slate-900">
              Line {row.lineCode} · {row.styleId} ({row.poNo})
            </h3>
            <StatusBadge label={row.isRepeat ? 'Repeat Style' : 'New Style'} tone={row.isRepeat ? 'info' : 'neutral'} />
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {row.buyer} · SMV {row.smv} · {row.manpower}M · {row.shiftHours}h shift · Ex-Factory{' '}
            <strong className="text-slate-800">{row.exFactory}</strong>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onJumpToFloor && (
            <button
              type="button"
              onClick={onJumpToFloor}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-3 text-xs font-bold text-white hover:bg-[#06636D]"
            >
              <Factory className="h-3.5 w-3.5" /> Log in Floor Ops
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            aria-label="Close drilldown"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Actionable Catch-Up Callout */}
      {row.catchUp.status === 'COMPLETED' ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Order plan completed ({fmtInt(row.actualCumToDate)} / {fmtInt(row.planQty)} pcs).</span>
        </div>
      ) : row.catchUp.status === 'OVERDUE' ? (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Ex-Factory Overdue:</strong> {fmtInt(row.catchUp.remainingQty)} pcs remain past{' '}
            <strong>{row.exFactory}</strong>. Coordinate shipment extension or split quantity to an alternate line immediately.
          </span>
        </div>
      ) : row.catchUp.status === 'AT_RISK' ? (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Catch-Up Action Required:</strong> Need{' '}
            <strong className="tnum">{fmtInt(row.catchUp.requiredPerDay)} pcs/day</strong> over{' '}
            <strong>{row.catchUp.remainingWorkingDays}</strong> working day(s) — that is{' '}
            <strong className="tnum">+{fmtInt(row.catchUp.gapPerDay)} pcs/day</strong> above steady cap ({fmtInt(row.catchUp.steadyDailyCap)} pcs/day).
            Plan ~<strong>{row.catchUp.extraOtHoursPerDay}h OT/day</strong> or add ~<strong>{extraOperatorsEst} manpower</strong> (or transfer balance to another line).
          </span>
        </div>
      ) : row.catchUp.status === 'BEHIND' ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Recoverable Backlog:</strong> Behind plan by{' '}
            <strong className="tnum">{fmtInt(Math.abs(row.varianceQty))} pcs</strong>, but achievable within peak cap ({fmtInt(row.catchUp.steadyDailyCap)} pcs/day) if Line {row.lineCode} hits{' '}
            <strong className="tnum">{fmtInt(row.catchUp.requiredPerDay)} pcs/day</strong> for the next{' '}
            <strong>{row.catchUp.remainingWorkingDays}</strong> working day(s).
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>
            On track — {fmtInt(row.catchUp.remainingQty)} pcs remaining across {row.catchUp.remainingWorkingDays} working day(s)
            ({fmtInt(row.catchUp.requiredPerDay)} pcs/day needed vs {fmtInt(row.catchUp.steadyDailyCap)} cap).
          </span>
        </div>
      )}

      {/* Chart */}
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748B' }} />
            <YAxis yAxisId="left" tick={{ fontSize: 10, fill: '#64748B' }} />
            <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: '#64748B' }} />
            <Tooltip />
            <ReferenceLine yAxisId="right" y={row.planQty} stroke="#94A3B8" strokeDasharray="4 4" />
            <Bar yAxisId="left" dataKey="plannedPcs" name="Daily Plan" fill="#FDE68A" radius={[4, 4, 0, 0]} />
            <Bar yAxisId="left" dataKey="actualPcs" name="Daily Actual" fill="#087F8C" radius={[4, 4, 0, 0]} />
            <Line yAxisId="right" type="monotone" dataKey="cumPlan" name="Cum. Plan" stroke="#D97706" strokeWidth={2} strokeDasharray="5 4" dot={false} />
            <Line yAxisId="right" type="monotone" dataKey="cumActual" name="Cum. Actual" stroke="#162238" strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Day-by-Day Table */}
      <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3 py-2">Day</th>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2 text-right">Curve%</th>
              <th className="px-3 py-2 text-right">Plan</th>
              <th className="px-3 py-2 text-right">Actual</th>
              <th className="px-3 py-2 text-right">Variance</th>
              <th className="px-3 py-2 text-right">Cum Plan</th>
              <th className="px-3 py-2 text-right">Cum Actual</th>
              <th className="px-3 py-2 text-right">Net Eff%</th>
              <th className="px-3 py-2">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {row.scheduleRows.map((d) => {
              const isToday = d.date === asOfDate;
              const isPastOrToday = d.date <= asOfDate || d.actualPcs > 0;
              return (
                <tr key={d.date} className={isToday ? 'bg-teal-50/70 font-semibold' : 'hover:bg-slate-50'}>
                  <td className="tnum px-3 py-2">D{d.day}</td>
                  <td className="tnum px-3 py-2">
                    {d.date}
                    {isToday && <span className="ml-1.5 rounded bg-teal-600 px-1.5 py-0.5 text-[9px] text-white">AS OF</span>}
                  </td>
                  <td className="tnum px-3 py-2 text-right">{d.curvePct}%</td>
                  <td className="tnum px-3 py-2 text-right">{fmtInt(d.plannedPcs)}</td>
                  <td className="tnum px-3 py-2 text-right font-bold">{isPastOrToday ? fmtInt(d.actualPcs) : '—'}</td>
                  <td
                    className={`tnum px-3 py-2 text-right font-semibold ${
                      !isPastOrToday
                        ? 'text-slate-300'
                        : d.dailyVariance >= 0
                          ? 'text-emerald-700'
                          : 'text-red-600'
                    }`}
                  >
                    {isPastOrToday
                      ? `${d.dailyVariance >= 0 ? '+' : ''}${fmtInt(d.dailyVariance)}`
                      : '—'}
                  </td>
                  <td className="tnum px-3 py-2 text-right text-slate-600">{fmtInt(d.cumPlan)}</td>
                  <td className="tnum px-3 py-2 text-right font-semibold text-slate-900">
                    {isPastOrToday ? fmtInt(d.cumActual) : '—'}
                  </td>
                  <td className="tnum px-3 py-2 text-right text-emerald-700">
                    {d.actualPcs > 0 ? fmtPct(d.netEffPct) : '—'}
                  </td>
                  <td className="px-3 py-2 text-[10px] text-slate-500">
                    {d.entryType === 'NONE' ? '—' : d.entryType}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
