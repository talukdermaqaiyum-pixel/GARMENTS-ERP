import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Factory, Gauge, Layers, Plus, CalendarRange, FileBarChart2 } from 'lucide-react';
import type { ErpDataset, WebRoute } from '../types/erp';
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
import { StatusBadge } from '../components/StatusBadge';
import { TODAY_ISO } from '../data/seedData';

interface Props {
  data: ErpDataset;
  onNavigate?: (route: WebRoute) => void;
}

export const DashboardPage: React.FC<Props> = ({ data, onNavigate }) => {
  const [floorFilter, setFloorFilter] = useState('ALL');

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

    // Weighted utilization: sum(required minutes) / sum(capacity minutes before Ex-Factory)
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

  // Real last-6-working-days trend computed from active plans ramp-up schedules + logged production
  const trendData = useMemo(() => {
    const workingDates: string[] = [];
    let cursor = TODAY_ISO;
    let guard = 0;
    while (workingDates.length < 6 && guard < 30) {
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
      const label = iso === TODAY_ISO
        ? 'Today'
        : dayNames[new Date(`${iso}T12:00:00Z`).getUTCDay()] + ' ' + iso.slice(8);
      return {
        day: label,
        actual: actualByDate[iso] ?? 0,
        target: targetByDate[iso] ?? 0,
      };
    });
  }, [activePlans, data.lines, data.shifts, data.production, lineIds, holidaySet]);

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

  const sortedSnapshot = useMemo(() => {
    return [...floorOrders]
      .sort((a, b) => {
        if (a.status === 'Completed' && b.status !== 'Completed') return 1;
        if (b.status === 'Completed' && a.status !== 'Completed') return -1;
        return a.ex_factory.localeCompare(b.ex_factory);
      })
      .slice(0, 5);
  }, [floorOrders]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
            Management Overview
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Factory Performance Dashboard</h2>
          <p className="text-xs text-slate-500">
            Helper-inclusive manpower (M = operators + helpers) · Peak Plan Eff% (65/55/50) · Net efficiency ≥ Gross when NPT &gt; 0.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={floorFilter}
            onChange={(e) => setFloorFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">All Floors</option>
            {data.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          {onNavigate && (
            <>
              <button
                onClick={() => onNavigate('orders')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-3.5 text-xs font-bold text-white hover:bg-[#06636D]"
              >
                <Plus className="h-3.5 w-3.5" /> New Order
              </button>
              <button
                onClick={() => onNavigate('loading')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <CalendarRange className="h-3.5 w-3.5" /> Line Gantt
              </button>
              <button
                onClick={() => onNavigate('reports')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FileBarChart2 className="h-3.5 w-3.5" /> Reports
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Good Output Today"
          value={`${fmtInt(totals.good)} pcs`}
          sub={
            totals.dailyCount > 0 && totals.hourlyCount > 0
              ? `${totals.hourlyCount} hourly · ${totals.dailyCount} daily`
              : totals.dailyCount > 0
                ? `${totals.dailyCount} daily line ${totals.dailyCount === 1 ? 'summary' : 'summaries'}`
                : `${totals.hourlyCount} logged hour slots`
          }
          icon={Factory}
          iconClass="bg-teal-50 text-teal-700"
        />
        <KpiCard
          label="Net / Gross Efficiency"
          value={fmtPct(totals.netEff)}
          sub={`Gross ${fmtPct(totals.grossEff)} · NPT ${fmtPct(totals.nptPctVal)}`}
          icon={Gauge}
          iconClass="bg-emerald-50 text-emerald-700"
          badge={<StatusBadge label={totals.netEff >= 65 ? 'On Target' : 'Watch'} tone={totals.netEff >= 65 ? 'success' : 'warning'} />}
        />
        <KpiCard
          label="Quality (DHU %)"
          value={fmtPct(totals.dhu, 2)}
          sub={`${totals.defects} defects / ${totals.checked} checked`}
          icon={CheckCircle2}
          iconClass={totals.dhu <= 8 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}
          badge={<StatusBadge label={totals.dhu <= 8 ? 'Good' : 'Review'} tone={totals.dhu <= 8 ? 'success' : 'danger'} />}
        />
        <KpiCard
          label="Capacity Utilization"
          value={fmtPct(totals.avgUtil)}
          sub={`${floorOrders.length} orders · ${activePlans.length} loaded`}
          icon={Layers}
          iconClass={capLevel === 'OVERBOOKED' ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}
          badge={
            <StatusBadge
              label={capLevel === 'OVERBOOKED' ? 'Overbooked' : capLevel === 'HIGH' ? 'High Load' : 'Open'}
              tone={capLevel === 'OVERBOOKED' ? 'danger' : capLevel === 'HIGH' ? 'warning' : 'success'}
            />
          }
        />
      </div>

      {/* Chart + Alerts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Production Output vs Target (Last 6 Working Days)</h3>
              <p className="text-xs text-slate-500">Live from active ramp-up plans &amp; floor logs (Fridays/holidays excluded)</p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#087F8C]" /> Actual</span>
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-500" /> Target</span>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Line type="monotone" dataKey="target" stroke="#D97706" strokeWidth={2.5} strokeDasharray="6 4" dot={false} />
                <Line type="monotone" dataKey="actual" stroke="#087F8C" strokeWidth={3} dot={{ r: 4, fill: '#087F8C' }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900">Operational Alerts</h3>
          <p className="mb-4 text-xs text-slate-500">Computed from plans, Risk Matrix &amp; SMV gate</p>
          <div className="space-y-3">
            {totals.overbookedPlans.map((p) => {
              const line = data.lines.find((l) => l.id === p.line_id);
              const ord = data.orders.find((o) => o.id === p.order_style_id);
              return (
                <AlertItem
                  key={p.id}
                  tone="danger"
                  title={`Overbooked Line ${line?.code} (${fmtPct(p.utilization_pct)})`}
                  body={`${ord?.style_id} exceeds available net capacity (>100%).`}
                />
              );
            })}
            {totals.latePlans.map((p) => {
              const ord = data.orders.find((o) => o.id === p.order_style_id);
              return (
                <AlertItem
                  key={`late-${p.id}`}
                  tone="danger"
                  title={`Ex-factory Risk: ${ord?.style_id}`}
                  body={`Projected end ${p.projected_end} exceeds ex-factory ${ord?.ex_factory}.`}
                />
              );
            })}
            {riskAlerts > 0 && (
              <AlertItem
                tone="danger"
                title={`${riskAlerts} Readiness Gate Risk(s)`}
                body="Flagged in Weekly Planning Risk Analysis (M/C folders / Special ops)."
              />
            )}
            {draftCount > 0 && (
              <AlertItem
                tone="warning"
                title={`${draftCount} Draft SMV awaiting approval`}
                body="Blocked from Line Loading Gantt until approved by IE."
              />
            )}
          </div>
        </div>
      </div>

      {/* Line Efficiency + Order Snapshot */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900">Line Performance (Net Efficiency)</h3>
          <p className="mb-4 text-xs text-slate-500">Active manpower (operators + helpers)</p>
          <div className="space-y-3">
            {filteredLines.map((line) => {
              const lp = todayProd.filter((p) => p.line_id === line.id);
              const good = lp.reduce((s, e) => s + e.good_qty, 0);
              const earned = lp.reduce((s, e) => s + earnedMinutes(e.good_qty, getSmv(e.order_style_id)), 0);
              const gross = lp.reduce(
                (s, e) =>
                  s +
                  grossAvailableMinutes(
                    directManpower(e.operators, e.helpers),
                    entryWorkingHours(e.hour_slot, getShiftHours(e.line_id, e.order_style_id)),
                  ),
                0,
              );
              const npt = lp.reduce((s, e) => s + e.npt_min, 0);
              const eff = netEfficiencyPct(earned, netAvailableMinutes(gross, npt));
              return (
                <div key={line.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-900">
                      Line {line.code} · {line.std_operators}+{line.std_helpers} ({directManpower(line.std_operators, line.std_helpers)}M)
                    </span>
                    <span className="tnum text-slate-700">
                      {fmtInt(good)} pcs · {fmtPct(eff)}
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full ${eff >= 65 ? 'bg-emerald-500' : eff >= 55 ? 'bg-amber-500' : 'bg-red-500'}`}
                      style={{ width: `${Math.min(100, Math.max(4, eff))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Order Snapshot</h3>
              <p className="text-xs text-slate-500">Critical buyer orders &amp; ex-factory schedule</p>
            </div>
            {onNavigate && (
              <button onClick={() => onNavigate('orders')} className="text-xs font-bold text-[#087F8C] hover:underline">
                View all →
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="pb-2">Style</th>
                  <th className="pb-2">Buyer</th>
                  <th className="pb-2 text-right">Qty</th>
                  <th className="pb-2 text-right">Ex-Factory</th>
                  <th className="pb-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedSnapshot.map((o) => {
                  const statusTone =
                    o.status === 'Running' || o.status === 'Completed'
                      ? 'success'
                      : o.status === 'Planned'
                        ? 'info'
                        : o.status === 'In Planning'
                          ? 'warning'
                          : 'neutral';
                  return (
                    <tr key={o.id} className="hover:bg-slate-50">
                      <td className="py-2.5 font-bold text-slate-900">{o.style_id}</td>
                      <td className="py-2.5 text-slate-600">{o.buyer}</td>
                      <td className="tnum py-2.5 text-right font-semibold">{fmtInt(o.qty)}</td>
                      <td className="tnum py-2.5 text-right text-slate-600">{o.ex_factory}</td>
                      <td className="py-2.5 text-right">
                        <StatusBadge label={o.status} tone={statusTone} />
                      </td>
                    </tr>
                  );
                })}
                {sortedSnapshot.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      No orders loaded on this floor yet.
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

const KpiCard: React.FC<{
  label: string;
  value: string;
  sub: string;
  icon: React.FC<{ className?: string }>;
  iconClass: string;
  badge?: React.ReactNode;
}> = ({ label, value, sub, icon: Icon, iconClass, badge }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex items-center justify-between">
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      <span className={`grid h-9 w-9 place-items-center rounded-xl ${iconClass}`}>
        <Icon className="h-4 w-4" />
      </span>
    </div>
    <div className="tnum mt-3 text-2xl font-extrabold tracking-tight text-slate-900">{value}</div>
    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
      {badge}
      <span>{sub}</span>
    </div>
  </div>
);

const AlertItem: React.FC<{ tone: 'danger' | 'warning'; title: string; body: string }> = ({ tone, title, body }) => (
  <div
    className={`flex gap-2.5 rounded-xl border p-3 text-xs ${
      tone === 'danger' ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-900'
    }`}
  >
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
    <div>
      <div className="font-semibold">{title}</div>
      <div className="mt-0.5 text-[11px] opacity-85">{body}</div>
    </div>
  </div>
);
