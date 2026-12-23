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
  capacityStatus,
  directManpower,
  earnedMinutes,
  fmtInt,
  fmtPct,
  grossAvailableMinutes,
  grossEfficiencyPct,
  netAvailableMinutes,
  netEfficiencyPct,
  nptPct,
  dhuPct,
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

  const totals = useMemo(() => {
    const good = todayProd.reduce((s, e) => s + e.good_qty, 0);
    const earned = todayProd.reduce((s, e) => s + earnedMinutes(e.good_qty, getSmv(e.order_style_id)), 0);
    const gross = todayProd.reduce(
      (s, e) => s + grossAvailableMinutes(directManpower(e.operators, e.helpers), 1),
      0,
    );
    const npt = todayProd.reduce((s, e) => s + e.npt_min, 0);
    const net = netAvailableMinutes(gross, npt);
    const checked = todayQc.reduce((s, q) => s + q.checked, 0);
    const defects = todayQc.reduce(
      (s, q) => s + Object.values(q.defects).reduce((a, b) => a + b, 0),
      0,
    );
    const activePlans = data.plans.filter((p) => lineIds.has(p.line_id));
    const avgUtil = activePlans.length
      ? activePlans.reduce((s, p) => s + p.utilization_pct, 0) / activePlans.length
      : 0;

    return {
      good,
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
  }, [todayProd, todayQc, data.plans, data.orders, lineIds]);

  const trendData = [
    { day: 'Mon', actual: 2890, target: 3100 },
    { day: 'Tue', actual: 3040, target: 3100 },
    { day: 'Wed', actual: 2970, target: 3150 },
    { day: 'Thu', actual: 3160, target: 3200 },
    { day: 'Sat', actual: 3120, target: 3200 },
    { day: 'Today', actual: totals.good, target: 3264 },
  ];

  const capLevel = capacityStatus(totals.avgUtil);
  const draftCount = data.standards.filter((s) => s.status === 'DRAFT').length;
  const riskAlerts = data.riskAnalysis.filter(
    (r) =>
      r.pattern_status === 'RISK' ||
      r.sample_status === 'RISK' ||
      r.fabrics_status === 'RISK' ||
      r.accessories_status === 'RISK' ||
      r.machines_folders_status === 'RISK' ||
      r.special_ops_status === 'RISK' ||
      r.emb_print_status === 'RISK',
  ).length;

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
          sub={`${todayProd.length} logged hour slots`}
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
          sub={`${data.orders.length} orders · ${data.plans.filter((p) => lineIds.has(p.line_id)).length} loaded`}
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
              <h3 className="text-sm font-bold text-slate-900">Production Output vs Target (Mon–Sat)</h3>
              <p className="text-xs text-slate-500">Friday automatically excluded as weekly factory holiday</p>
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
              const gross = lp.reduce((s, e) => s + grossAvailableMinutes(directManpower(e.operators, e.helpers), 1), 0);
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
                {data.orders.slice(0, 5).map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td className="py-2.5 font-bold text-slate-900">{o.style_id}</td>
                    <td className="py-2.5 text-slate-600">{o.buyer}</td>
                    <td className="tnum py-2.5 text-right font-semibold">{fmtInt(o.qty)}</td>
                    <td className="tnum py-2.5 text-right text-slate-600">{o.ex_factory}</td>
                    <td className="py-2.5 text-right">
                      <StatusBadge label={o.status} tone={o.status === 'Running' ? 'success' : o.status === 'Planned' ? 'info' : 'neutral'} />
                    </td>
                  </tr>
                ))}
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
