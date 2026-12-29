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
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Factory,
  Gauge,
  Layers,
  Plus,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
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
  const [hideGuide, setHideGuide] = useState(false);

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

  const hasChartData = trendData.some((d) => d.actual > 0 || d.target > 0);
  const capLevel = capacityStatus(totals.avgUtil);
  const draftCount = data.standards.filter(
    (s) => s.status === 'DRAFT' && (floorFilter === 'ALL' || floorOrderIds.has(s.order_style_id)),
  ).length;
  const approvedCount = data.standards.filter((s) => s.status === 'APPROVED').length;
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

  const totalAlerts = totals.overbookedPlans.length + totals.latePlans.length + (riskAlerts > 0 ? 1 : 0) + (draftCount > 0 ? 1 : 0);

  // Daily workflow guide (auto-shown when user has pending setup or 0 production logged today)
  const workflowSteps: Array<{
    title: string;
    detail: string;
    done: boolean;
    route: WebRoute;
  }> = [
    {
      title: '1. Buyer Orders',
      detail: data.orders.length > 0 ? `${data.orders.length} orders active` : 'Add your first PO',
      done: data.orders.length > 0,
      route: 'orders',
    },
    {
      title: '2. Approve SMV',
      detail: draftCount > 0 ? `${draftCount} draft awaiting IE` : `${approvedCount} styles approved`,
      done: approvedCount > 0 && draftCount === 0,
      route: 'ie',
    },
    {
      title: '3. Load Sewing Lines',
      detail: activePlans.length > 0 ? `${activePlans.length} lines scheduled` : 'Assign styles to lines',
      done: activePlans.length > 0,
      route: 'loading',
    },
    {
      title: '4. Log Today’s Output',
      detail: todayProd.length > 0 ? `${fmtInt(totals.good)} pcs logged` : 'Enter hourly or daily output',
      done: todayProd.length > 0,
      route: 'floor',
    },
  ];
  const showWorkflowGuide = !hideGuide && workflowSteps.some((s) => !s.done);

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
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Factory Overview</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Live sewing output, efficiency, quality &amp; delivery health for <span className="font-semibold text-slate-700">{TODAY_ISO}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={floorFilter}
            onChange={(e) => setFloorFilter(e.target.value)}
            aria-label="Filter by floor"
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm focus:border-teal-600 focus:outline-none"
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
                onClick={() => onNavigate('andon')}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
              >
                <Tv className="h-3.5 w-3.5 text-teal-700" /> Andon TV
              </button>
              <button
                onClick={() => onNavigate('orders')}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#087F8C] px-3.5 text-xs font-bold text-white shadow-sm hover:bg-[#06636D]"
              >
                <Plus className="h-3.5 w-3.5" /> New Order
              </button>
            </>
          )}
        </div>
      </div>

      {/* Guided Daily Workflow Strip (eliminates blank-dashboard confusion) */}
      {showWorkflowGuide && onNavigate && (
        <div className="rounded-2xl border border-teal-200/80 bg-gradient-to-r from-teal-50/90 via-white to-slate-50 p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#087F8C] text-white">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <div>
                <h3 className="text-xs font-bold text-slate-900">Quick Daily Workflow</h3>
                <p className="text-[11px] text-slate-500">Click any pending step below to keep today’s factory metrics live</p>
              </div>
            </div>
            <button
              onClick={() => setHideGuide(true)}
              title="Dismiss checklist"
              className="grid h-7 w-7 place-items-center rounded-md text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {workflowSteps.map((step) => (
              <button
                key={step.title}
                onClick={() => onNavigate(step.route)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
                  step.done
                    ? 'border-emerald-200/70 bg-emerald-50/50 hover:bg-emerald-50'
                    : 'border-slate-200 bg-white shadow-sm hover:border-teal-400 hover:bg-teal-50/40'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {step.done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0 text-amber-500" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-slate-900">{step.title}</div>
                    <div className="truncate text-[11px] text-slate-500">{step.detail}</div>
                  </div>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Clickable KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Good Output Today"
          value={`${fmtInt(totals.good)} pcs`}
          sub={
            totals.dailyCount > 0 && totals.hourlyCount > 0
              ? `${totals.hourlyCount} hourly · ${totals.dailyCount} daily`
              : totals.dailyCount > 0
                ? `${totals.dailyCount} daily ${totals.dailyCount === 1 ? 'entry' : 'entries'}`
                : `${totals.hourlyCount} hourly entries`
          }
          icon={Factory}
          iconClass="bg-teal-50 text-teal-700"
          onClick={onNavigate ? () => onNavigate('floor') : undefined}
        />
        <KpiCard
          label="Net Efficiency"
          value={fmtPct(totals.netEff)}
          sub={`Gross ${fmtPct(totals.grossEff)} · NPT ${fmtPct(totals.nptPctVal)}`}
          icon={Gauge}
          iconClass="bg-emerald-50 text-emerald-700"
          badge={
            <StatusBadge
              label={todayProd.length === 0 ? 'No logs' : totals.netEff >= 65 ? 'On Target' : 'Watch'}
              tone={todayProd.length === 0 ? 'neutral' : totals.netEff >= 65 ? 'success' : 'warning'}
            />
          }
          onClick={onNavigate ? () => onNavigate('catchup') : undefined}
        />
        <KpiCard
          label="Quality (DHU %)"
          value={fmtPct(totals.dhu, 2)}
          sub={`${totals.defects} defects / ${totals.checked} checked`}
          icon={CheckCircle2}
          iconClass={totals.dhu <= 8 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}
          badge={
            <StatusBadge
              label={totals.checked === 0 ? 'Pending' : totals.dhu <= 8 ? 'Good' : 'Review'}
              tone={totals.checked === 0 ? 'neutral' : totals.dhu <= 8 ? 'success' : 'danger'}
            />
          }
          onClick={onNavigate ? () => onNavigate('quality') : undefined}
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
          onClick={onNavigate ? () => onNavigate('capacity') : undefined}
        />
      </div>

      {/* Chart + Actionable Alerts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Output vs Target (Last 6 Working Days)</h3>
              <p className="text-xs text-slate-500">Fridays and factory holidays automatically excluded</p>
            </div>
            <div className="flex items-center gap-4 text-[11px] font-medium text-slate-500">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#087F8C]" /> Actual</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Target</span>
            </div>
          </div>

          <div className="relative h-64 w-full">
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
            {!hasChartData && onNavigate && (
              <div className="absolute inset-0 flex flex-col items-center justify-center rounded-xl bg-white/75 backdrop-blur-[1px]">
                <p className="text-xs font-semibold text-slate-600">No production output logged in the last 6 days yet</p>
                <button
                  onClick={() => onNavigate('floor')}
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-[#087F8C] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#06636D]"
                >
                  <Plus className="h-3.5 w-3.5" /> Log Today’s Output
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Action Needed</h3>
              <p className="text-xs text-slate-500">Click any alert to resolve it</p>
            </div>
            {totalAlerts > 0 && <StatusBadge label={`${totalAlerts}`} tone="warning" />}
          </div>

          <div className="space-y-2.5">
            {totals.overbookedPlans.map((p) => {
              const line = data.lines.find((l) => l.id === p.line_id);
              const ord = data.orders.find((o) => o.id === p.order_style_id);
              return (
                <AlertItem
                  key={p.id}
                  tone="danger"
                  title={`Line ${line?.code} Overbooked (${fmtPct(p.utilization_pct)})`}
                  body={`${ord?.style_id} exceeds available line capacity.`}
                  onClick={onNavigate ? () => onNavigate('loading') : undefined}
                />
              );
            })}
            {totals.latePlans.map((p) => {
              const ord = data.orders.find((o) => o.id === p.order_style_id);
              return (
                <AlertItem
                  key={`late-${p.id}`}
                  tone="danger"
                  title={`Delivery Risk: ${ord?.style_id}`}
                  body={`Ends ${p.projected_end} vs Ex-Factory ${ord?.ex_factory}.`}
                  onClick={onNavigate ? () => onNavigate('loading') : undefined}
                />
              );
            })}
            {riskAlerts > 0 && (
              <AlertItem
                tone="danger"
                title={`${riskAlerts} Pre-Production Risk(s)`}
                body="Open T&A & Risk Gates to review blockers."
                onClick={onNavigate ? () => onNavigate('sops') : undefined}
              />
            )}
            {draftCount > 0 && (
              <AlertItem
                tone="warning"
                title={`${draftCount} Draft SMV Pending Approval`}
                body="Approve SMV in IE Standards to unlock line loading."
                onClick={onNavigate ? () => onNavigate('ie') : undefined}
              />
            )}
            {totalAlerts === 0 && (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-emerald-900">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                <div>
                  <div className="text-xs font-bold">All Clear!</div>
                  <div className="text-[11px] text-emerald-700">No overbooked lines, late schedules, or draft SMVs.</div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Line Performance + Order Snapshot */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Line Performance Today</h3>
              <p className="text-xs text-slate-500">Output &amp; net efficiency by sewing line</p>
            </div>
            {onNavigate && (
              <button onClick={() => onNavigate('floor')} className="text-xs font-bold text-[#087F8C] hover:underline">
                Floor Ops →
              </button>
            )}
          </div>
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
                <div key={line.id} className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-900">
                      Line {line.code} <span className="font-normal text-slate-500">· {directManpower(line.std_operators, line.std_helpers)} workers</span>
                    </span>
                    <span className="tnum text-slate-700">
                      {fmtInt(good)} pcs · <span className="font-bold">{fmtPct(eff)}</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full transition-all ${
                        good === 0 ? 'bg-slate-300' : eff >= 65 ? 'bg-emerald-500' : eff >= 55 ? 'bg-amber-500' : 'bg-red-500'
                      }`}
                      style={{ width: `${good === 0 ? 0 : Math.min(100, Math.max(4, eff))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Upcoming Shipments</h3>
              <p className="text-xs text-slate-500">Next buyer orders by ex-factory date</p>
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
                  <th className="pb-2.5">Style</th>
                  <th className="pb-2.5">Buyer</th>
                  <th className="pb-2.5 text-right">Qty</th>
                  <th className="pb-2.5 text-right">Ex-Factory</th>
                  <th className="pb-2.5 text-right">Status</th>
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
                    <tr
                      key={o.id}
                      onClick={onNavigate ? () => onNavigate('orders') : undefined}
                      className={onNavigate ? 'cursor-pointer hover:bg-slate-50' : 'hover:bg-slate-50'}
                    >
                      <td className="py-3 font-bold text-slate-900">{o.style_id}</td>
                      <td className="py-3 text-slate-600">{o.buyer}</td>
                      <td className="tnum py-3 text-right font-semibold">{fmtInt(o.qty)}</td>
                      <td className="tnum py-3 text-right text-slate-600">{o.ex_factory}</td>
                      <td className="py-3 text-right">
                        <StatusBadge label={o.status} tone={statusTone} />
                      </td>
                    </tr>
                  );
                })}
                {sortedSnapshot.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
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
  onClick?: () => void;
}> = ({ label, value, sub, icon: Icon, iconClass, badge, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={!onClick}
    className={`group rounded-2xl border border-slate-200/90 bg-white p-5 text-left shadow-sm transition ${
      onClick ? 'cursor-pointer hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-md' : ''
    }`}
  >
    <div className="flex items-center justify-between">
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      <span className={`grid h-9 w-9 place-items-center rounded-xl ${iconClass}`}>
        <Icon className="h-4 w-4" />
      </span>
    </div>
    <div className="tnum mt-3 text-2xl font-extrabold tracking-tight text-slate-900">{value}</div>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
      <div className="flex flex-wrap items-center gap-2">
        {badge}
        <span>{sub}</span>
      </div>
      {onClick && (
        <ArrowRight className="h-3.5 w-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-teal-600" />
      )}
    </div>
  </button>
);

const AlertItem: React.FC<{
  tone: 'danger' | 'warning';
  title: string;
  body: string;
  onClick?: () => void;
}> = ({ tone, title, body, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={!onClick}
    className={`flex w-full items-start justify-between gap-2.5 rounded-xl border p-3 text-left text-xs transition ${
      tone === 'danger'
        ? 'border-red-200 bg-red-50/90 text-red-900 hover:bg-red-100/70'
        : 'border-amber-200 bg-amber-50/90 text-amber-900 hover:bg-amber-100/70'
    }`}
  >
    <div className="flex gap-2.5">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <div className="font-semibold">{title}</div>
        <div className="mt-0.5 text-[11px] opacity-85">{body}</div>
      </div>
    </div>
    {onClick && <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60" />}
  </button>
);
