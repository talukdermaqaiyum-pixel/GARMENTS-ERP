import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Maximize2,
  Minimize2,
  RefreshCw,
  ShieldAlert,
  Tv,
  Users,
} from 'lucide-react';
import type { EfficiencyBasis, ErpDataset, WebRoute } from '../types/erp';
import {
  achievementTone,
  activeLineDailyTarget,
  cumulativeHourlyTarget,
  dhuPct,
  earnedMinutes,
  effectiveManpower,
  entryWorkingHours,
  fmtInt,
  fmtPct,
  grossAvailableMinutes,
  hourlyTarget,
  isFullDaySlot,
  netAvailableMinutes,
  netEfficiencyPct,
  peakPlanEffByTier,
  rftPct,
  shiftHourIndex,
  standardPlanningLadder,
  workingDaysBetweenIso,
} from '../lib/ieFormulas';
import { TODAY_ISO } from '../data/seedData';

interface Props {
  data: ErpDataset;
  efficiencyBasis?: EfficiencyBasis;
  onNavigate: (route: WebRoute) => void;
  onRefreshLive?: () => Promise<void> | void;
}

const SLOTS = [
  '08:00-09:00',
  '09:00-10:00',
  '10:00-11:00',
  '11:00-12:00',
  '13:00-14:00',
  '14:00-15:00',
  '15:00-16:00',
  '16:00-17:00',
  '17:00-18:00',
  '18:00-19:00',
];

export const AndonBoardPage: React.FC<Props> = ({
  data,
  efficiencyBasis = 'HELPER_INCLUSIVE',
  onNavigate,
  onRefreshLive,
}) => {
  const [selectedFloorId, setSelectedFloorId] = useState<string>('ALL');
  const [refreshSec, setRefreshSec] = useState<number>(30);
  const [countdown, setCountdown] = useState<number>(30);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [nowTime, setNowTime] = useState(() => new Date());
  const [lastSyncedAt, setLastSyncedAt] = useState(() => new Date());
  const [refreshing, setRefreshing] = useState(false);

  const holidaySet = useMemo(() => new Set(data.holidays.map((h) => h.date)), [data.holidays]);

  const onRefreshLiveRef = useRef(onRefreshLive);
  onRefreshLiveRef.current = onRefreshLive;
  const countdownRef = useRef(refreshSec);
  const autoRefreshInFlightRef = useRef(false);

  // Wall clock & auto-refresh ticker (side-effects kept outside state updaters)
  useEffect(() => {
    countdownRef.current = refreshSec;
    setCountdown(refreshSec);
    const id = window.setInterval(() => {
      setNowTime(new Date());
      if (refreshSec <= 0) return;
      if (countdownRef.current <= 1) {
        countdownRef.current = refreshSec;
        setCountdown(refreshSec);
        if (!autoRefreshInFlightRef.current) {
          const fn = onRefreshLiveRef.current;
          if (fn) {
            autoRefreshInFlightRef.current = true;
            Promise.resolve(fn()).finally(() => {
              autoRefreshInFlightRef.current = false;
              setLastSyncedAt(new Date());
            });
          } else {
            setLastSyncedAt(new Date());
          }
        }
      } else {
        countdownRef.current -= 1;
        setCountdown(countdownRef.current);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [refreshSec]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browser may block fullscreen in sandboxed iframe; ignore gracefully
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      if (onRefreshLiveRef.current) await onRefreshLiveRef.current();
      setLastSyncedAt(new Date());
      countdownRef.current = refreshSec;
      setCountdown(refreshSec);
    } finally {
      setRefreshing(false);
    }
  };

  const visibleLines = useMemo(() => {
    return data.lines.filter(
      (l) => l.active && (selectedFloorId === 'ALL' || l.floor_id === selectedFloorId),
    );
  }, [data.lines, selectedFloorId]);

  const lineCards = useMemo(() => {
    return visibleLines.map((line) => {
      const floor = data.floors.find((f) => f.id === line.floor_id);
      const todayProd = data.production.filter((p) => p.line_id === line.id && p.date === TODAY_ISO);
      const todayQc = data.qc.filter((q) => q.line_id === line.id && q.date === TODAY_ISO);

      // Active running plan on this line
      const runningPlan =
        data.plans.find(
          (pl) => pl.line_id === line.id && pl.start_date <= TODAY_ISO && pl.projected_end >= TODAY_ISO,
        ) ??
        data.plans.find((pl) => pl.line_id === line.id && todayProd.some((p) => p.order_style_id === pl.order_style_id)) ??
        data.plans.find((pl) => pl.line_id === line.id) ??
        null;

      const orderId = todayProd[0]?.order_style_id ?? runningPlan?.order_style_id ?? null;
      const order = orderId ? data.orders.find((o) => o.id === orderId) ?? null : null;
      const std = orderId ? data.standards.find((s) => s.order_style_id === orderId) ?? null : null;
      const smv = std?.smv ?? 18;
      const targetEff = peakPlanEffByTier(order?.complexity, smv);
      const shiftHours = runningPlan
        ? (data.shifts.find((sh) => sh.id === runningPlan.shift_id)?.net_hours ?? 10)
        : 10;

      const resolvePlanTargetParams = (oid: string) => {
        const o = data.orders.find((x) => x.id === oid) ?? null;
        const st = data.standards.find((s) => s.order_style_id === oid) ?? null;
        const pl = data.plans.find((p) => p.line_id === line.id && p.order_style_id === oid) ?? runningPlan;
        const pSmv = st?.smv ?? smv;
        const pEff = peakPlanEffByTier(o?.complexity, pSmv);
        const pShiftHrs = pl ? (data.shifts.find((sh) => sh.id === pl.shift_id)?.net_hours ?? shiftHours) : shiftHours;
        let pCurve = 100;
        let pRunDay = 1;
        let pEffHours = pShiftHrs;
        if (pl && pl.start_date <= TODAY_ISO) {
          pRunDay = Math.max(1, workingDaysBetweenIso(pl.start_date, TODAY_ISO, holidaySet));
          const ladder =
            st?.learning_curve && st.learning_curve.length > 0
              ? st.learning_curve
              : standardPlanningLadder(pSmv, Boolean(pl.is_repeat_style));
          if (ladder.length > 0) {
            pCurve = ladder[Math.min(pRunDay - 1, ladder.length - 1)];
          }
          if (pRunDay === 1) {
            const feedingMin = pl.feeding_time_min ?? st?.cot_min ?? 0;
            if (feedingMin > 0) {
              pEffHours = Math.max(0.5, pShiftHrs - feedingMin / 60);
            }
          }
        }
        return { smv: pSmv, targetEff: pEff, shiftHours: pShiftHrs, effHours: pEffHours, curvePct: pCurve, runDay: pRunDay, hasPlan: Boolean(pl) };
      };

      const primaryParams = orderId ? resolvePlanTargetParams(orderId) : { smv, targetEff, shiftHours, effHours: shiftHours, curvePct: 100, runDay: 1, hasPlan: Boolean(runningPlan) };
      const curvePct = primaryParams.curvePct;
      const runDay = primaryParams.runDay;

      const goodQty = todayProd.reduce((s, e) => s + e.good_qty, 0);
      let grossMin = 0;
      let totalHrs = 0;
      let opHrs = 0;
      let hlpHrs = 0;
      const hrsByOrder = new Map<string, number>();
      todayProd.forEach((e) => {
        const hrs = entryWorkingHours(e.hour_slot, shiftHours, e.actual_hours);
        totalHrs += hrs;
        opHrs += e.operators * hrs;
        hlpHrs += e.helpers * hrs;
        grossMin += grossAvailableMinutes(effectiveManpower(e.operators, e.helpers, efficiencyBasis), hrs);
        hrsByOrder.set(e.order_style_id, (hrsByOrder.get(e.order_style_id) ?? 0) + hrs);
      });
      const ops = totalHrs > 0 ? Math.round(opHrs / totalHrs) : line.std_operators;
      const hlp = totalHrs > 0 ? Math.round(hlpHrs / totalHrs) : line.std_helpers;
      const manpower = effectiveManpower(ops, hlp, efficiencyBasis);

      const nptMin = todayProd.reduce((s, e) => s + e.npt_min, 0);
      const latestNptEntry = [...todayProd].reverse().find((e) => e.npt_min > 0);
      const netMin = netAvailableMinutes(grossMin, nptMin);
      const earnedMin = todayProd.reduce((s, e) => {
        const eSmv = data.standards.find((st) => st.order_style_id === e.order_style_id)?.smv ?? smv;
        return s + earnedMinutes(e.good_qty, eSmv);
      }, 0);
      const netEff = netEfficiencyPct(earnedMin, netMin);

      const isIdle = !runningPlan;
      const hasFullDay = todayProd.some((e) => isFullDaySlot(e.hour_slot));
      let fullDayTgt = 0;
      let perHrTgt = 0;
      if (!isIdle) {
        if (hrsByOrder.size > 1 && totalHrs > 0) {
          // Mid-day style changeover: blend daily & hourly targets across logged styles by hours worked
          hrsByOrder.forEach((styleHrs, oid) => {
            const p = resolvePlanTargetParams(oid);
            const weight = styleHrs / totalHrs;
            fullDayTgt += activeLineDailyTarget({
              hasAllocation: p.hasPlan,
              manpower,
              workingHours: p.effHours,
              targetEffPct: p.targetEff,
              curvePct: p.curvePct,
              smvMin: p.smv,
            }) * weight;
            perHrTgt += hourlyTarget(manpower, p.effHours, p.targetEff, p.curvePct, p.smv) * weight;
          });
          fullDayTgt = Math.round(fullDayTgt);
          perHrTgt = Math.round(perHrTgt);
        } else {
          fullDayTgt = activeLineDailyTarget({
            hasAllocation: !isIdle,
            manpower,
            workingHours: primaryParams.effHours,
            targetEffPct: primaryParams.targetEff,
            curvePct: primaryParams.curvePct,
            smvMin: primaryParams.smv,
          });
          perHrTgt = hourlyTarget(manpower, primaryParams.effHours, primaryParams.targetEff, primaryParams.curvePct, primaryParams.smv);
        }
      }
      const hourlyOnly = todayProd.filter((e) => !isFullDaySlot(e.hour_slot));

      // Cumulative target up to the latest logged hour slot (or full-day target when FULL_DAY logged / planned with 0 logs)
      const latestHourlySlot = hourlyOnly.reduce<string | null>((latest, entry) => {
        if (!latest) return entry.hour_slot;
        const curIdx = shiftHourIndex(entry.hour_slot) ?? 0;
        const prevIdx = shiftHourIndex(latest) ?? 0;
        return curIdx >= prevIdx ? entry.hour_slot : latest;
      }, null);

      const toDateTarget = isIdle
        ? 0
        : hasFullDay || !latestHourlySlot
          ? fullDayTgt
          : cumulativeHourlyTarget(perHrTgt, latestHourlySlot, fullDayTgt);
      const hasLogs = todayProd.length > 0;
      const cumVariance = hasLogs && toDateTarget > 0 ? goodQty - toDateTarget : null;
      const achievementPct = hasLogs && toDateTarget > 0 ? (goodQty / toDateTarget) * 100 : null;

      // Hourly spark slots (sum multiple styles if changeover occurs in same hour slot)
      let runningHourlyCum = 0;
      const sparkSlots = SLOTS.map((slot) => {
        const slotEntries = hourlyOnly.filter((e) => e.hour_slot === slot);
        if (slotEntries.length === 0) return null;
        const slotQty = slotEntries.reduce((s, e) => s + e.good_qty, 0);
        runningHourlyCum += slotQty;
        const cumTgt = cumulativeHourlyTarget(perHrTgt, slot, fullDayTgt);
        const pct = cumTgt > 0 ? (runningHourlyCum / cumTgt) * 100 : 0;
        const varQty = cumTgt > 0 ? runningHourlyCum - cumTgt : 0;
        return {
          slot: slot.slice(0, 5),
          qty: slotQty,
          varQty,
          pct,
          tone: achievementTone(pct),
        };
      }).filter((x): x is NonNullable<typeof x> => x !== null);

      const checked = todayQc.reduce((s, q) => s + q.checked, 0);
      const pass = todayQc.reduce((s, q) => s + q.pass_qty, 0);
      const defects = todayQc.reduce(
        (s, q) => s + Object.values(q.defects).reduce((a, b) => a + b, 0),
        0,
      );
      const rft = rftPct(pass, checked);
      const dhu = dhuPct(defects, checked);

      const hasQualityAlert = checked > 0 && dhu > 8;
      const hasNptAlert = nptMin >= 90;
      const tone: 'idle' | 'no_data' | 'green' | 'amber' | 'red' = isIdle
        ? 'idle'
        : !hasLogs || achievementPct === null
          ? 'no_data'
          : achievementTone(achievementPct);

      return {
        line,
        floorName: floor?.name ?? '',
        order,
        smv,
        runDay,
        curvePct,
        ops,
        hlp,
        manpower,
        isIdle,
        hasLogs,
        goodQty,
        toDateTarget,
        fullDayTgt,
        cumVariance,
        achievementPct,
        earnedMin,
        netMin,
        netEff,
        nptMin,
        latestNptReason: latestNptEntry?.npt_reason_name ?? null,
        checked,
        rft,
        dhu,
        sparkSlots: sparkSlots.slice(-6),
        tone,
        hasQualityAlert,
        hasNptAlert,
      };
    });
  }, [visibleLines, data, holidaySet, efficiencyBasis]);

  const factoryTotals = useMemo(() => {
    const totalOut = lineCards.reduce((s, c) => s + c.goodQty, 0);
    const totalTgt = lineCards.reduce((s, c) => s + (c.isIdle ? 0 : c.toDateTarget), 0);
    const activeCards = lineCards.filter((c) => c.hasLogs);
    const totalEarned = activeCards.reduce((s, c) => s + c.earnedMin, 0);
    const totalNet = activeCards.reduce((s, c) => s + c.netMin, 0);
    const avgNetEff =
      activeCards.length > 0 && totalNet > 0
        ? netEfficiencyPct(totalEarned, totalNet)
        : null;
    const totalNpt = lineCards.reduce((s, c) => s + c.nptMin, 0);
    const totalChecked = lineCards.reduce((s, c) => s + c.checked, 0);
    const weightedRft =
      totalChecked > 0
        ? lineCards.reduce((s, c) => s + c.rft * c.checked, 0) / totalChecked
        : 0;
    const weightedDhu =
      totalChecked > 0
        ? lineCards.reduce((s, c) => s + c.dhu * c.checked, 0) / totalChecked
        : 0;
    const alertCount = lineCards.filter(
      (c) => c.tone === 'red' || c.hasQualityAlert || c.hasNptAlert,
    ).length;
    return {
      totalOut,
      totalTgt,
      hasLogs: activeCards.length > 0,
      achPct: activeCards.length > 0 && totalTgt > 0 ? (totalOut / totalTgt) * 100 : null,
      avgNetEff,
      totalNpt,
      totalChecked,
      weightedRft,
      weightedDhu,
      alertCount,
    };
  }, [lineCards]);

  return (
    <div
      className={`${
        isFullscreen ? 'fixed inset-0 z-50 overflow-y-auto p-6' : 'rounded-3xl p-5 sm:p-6'
      } min-h-[calc(100vh-110px)] bg-[#0B1220] text-slate-100 shadow-2xl`}
    >
      {/* Top TV Control Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-cyan-400 to-teal-600 text-slate-950 shadow-lg shadow-teal-500/20">
            <Tv className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />
              <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-400">
                Live Floor Andon Display
              </span>
            </div>
            <h2 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
              Sewing Floor Real-Time Production Board
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Floor selector */}
          <select
            value={selectedFloorId}
            onChange={(e) => setSelectedFloorId(e.target.value)}
            className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-bold text-slate-200"
          >
            <option value="ALL">All Floors ({data.lines.filter((l) => l.active).length} Lines)</option>
            {data.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          {/* Auto-refresh interval */}
          <select
            value={refreshSec}
            onChange={(e) => setRefreshSec(Number(e.target.value))}
            className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-bold text-slate-200"
            title="Auto-refresh cadence"
          >
            <option value={15}>Auto: 15s</option>
            <option value={30}>Auto: 30s</option>
            <option value={60}>Auto: 60s</option>
            <option value={0}>Auto: Off</option>
          </select>

          <button
            type="button"
            onClick={handleManualRefresh}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-bold text-cyan-300 hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshSec > 0 ? `${countdown}s` : 'Sync'}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-xs font-bold text-white hover:bg-teal-500"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-4 w-4" /> Exit TV Fullscreen
              </>
            ) : (
              <>
                <Maximize2 className="h-4 w-4" /> TV Fullscreen
              </>
            )}
          </button>

          {!isFullscreen && (
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-bold text-slate-300 hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Portal
            </button>
          )}

          {/* Live Digital Wall Clock */}
          <div className="rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-1.5 text-right">
            <div className="tnum font-mono text-base font-extrabold tracking-wider text-white">
              {nowTime.toLocaleTimeString([], { hour12: false })}
            </div>
            <div className="tnum text-[10px] font-semibold text-slate-400">
              {TODAY_ISO} · Synced {lastSyncedAt.toLocaleTimeString([], { hour12: false })}
            </div>
          </div>
        </div>
      </div>

      {/* Top Factory KPI Strip */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
            <span>Floor Output vs Target</span>
            <Activity className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="tnum mt-2 flex items-baseline gap-2">
            <span className="text-3xl font-black text-white">
              {factoryTotals.hasLogs ? fmtInt(factoryTotals.totalOut) : 'No data'}
            </span>
            <span className="text-sm font-bold text-slate-400">
              {factoryTotals.totalTgt > 0 ? `/ ${fmtInt(factoryTotals.totalTgt)} pcs` : '· No active target'}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
              {factoryTotals.achPct !== null && (
                <div
                  className={`h-full rounded-full ${
                    factoryTotals.achPct >= 95
                      ? 'bg-emerald-400'
                      : factoryTotals.achPct >= 85
                        ? 'bg-amber-400'
                        : 'bg-rose-500'
                  }`}
                  style={{ width: `${Math.min(100, factoryTotals.achPct)}%` }}
                />
              )}
            </div>
            <span className="tnum text-xs font-extrabold text-cyan-300">
              {factoryTotals.achPct !== null ? fmtPct(factoryTotals.achPct, 0) : 'No data'}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
            <span>Average Net Efficiency</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="tnum mt-2 text-3xl font-black text-emerald-400">
            {factoryTotals.avgNetEff !== null ? fmtPct(factoryTotals.avgNetEff) : 'No data'}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Active lines helper-inclusive (M = Op + Hlp)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
            <span>Floor Quality (RFT / DHU)</span>
            <ShieldAlert
              className={`h-4 w-4 ${factoryTotals.weightedDhu > 8 ? 'text-rose-400' : 'text-emerald-400'}`}
            />
          </div>
          <div className="tnum mt-2 flex items-baseline gap-3">
            <span className="text-3xl font-black text-white">
              {factoryTotals.totalChecked > 0 ? fmtPct(factoryTotals.weightedRft) : 'No data'}
            </span>
            {factoryTotals.totalChecked > 0 && (
              <span
                className={`text-sm font-extrabold ${
                  factoryTotals.weightedDhu > 8 ? 'text-rose-400' : 'text-amber-300'
                }`}
              >
                DHU {fmtPct(factoryTotals.weightedDhu, 1)}
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {fmtInt(factoryTotals.totalChecked)} pcs inspected today
          </div>
        </div>

        <div
          className={`rounded-2xl border p-4 ${
            factoryTotals.alertCount > 0
              ? 'border-rose-500/60 bg-rose-950/40'
              : 'border-slate-800 bg-slate-900/90'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
            <span>Andon Alerts &amp; NPT</span>
            <AlertTriangle
              className={`h-4 w-4 ${factoryTotals.alertCount > 0 ? 'animate-pulse text-rose-400' : 'text-emerald-400'}`}
            />
          </div>
          <div className="tnum mt-2 flex items-baseline gap-3">
            <span
              className={`text-3xl font-black ${
                factoryTotals.alertCount > 0 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {factoryTotals.alertCount} {factoryTotals.alertCount === 1 ? 'Alert' : 'Alerts'}
            </span>
            <span className="text-sm font-bold text-amber-300">{fmtInt(factoryTotals.totalNpt)}m NPT</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {factoryTotals.alertCount > 0
              ? 'Deficit <85%, DHU >8%, or NPT ≥90m'
              : 'All sewing lines operating normally'}
          </div>
        </div>
      </div>

      {/* Line-by-Line Andon Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {lineCards.map((c) => {
          const borderCls =
            c.tone === 'green'
              ? 'border-emerald-500/60 bg-slate-900/95'
              : c.tone === 'amber'
                ? 'border-amber-500/60 bg-slate-900/95'
                : c.tone === 'red'
                  ? 'border-rose-500 bg-rose-950/30'
                  : 'border-slate-800 bg-slate-900/60';
          const pillCls =
            c.tone === 'green'
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
              : c.tone === 'amber'
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : c.tone === 'red'
                  ? 'bg-rose-500/25 text-rose-300 border-rose-500/60 animate-pulse'
                  : 'bg-slate-800 text-slate-400 border-slate-700';
          const statusLabel =
            c.tone === 'green'
              ? 'ON TARGET'
              : c.tone === 'amber'
                ? 'WATCH'
                : c.tone === 'red'
                  ? 'ANDON DEFICIT'
                  : c.tone === 'no_data'
                    ? 'NO DATA'
                    : 'IDLE';

          return (
            <div
              key={c.line.id}
              className={`flex flex-col justify-between rounded-2xl border-2 p-5 shadow-xl transition ${borderCls}`}
            >
              {/* Card Header */}
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-2xl font-black tracking-tight text-white">
                        LINE {c.line.code}
                      </span>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                        {c.floorName}
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-semibold text-cyan-300">
                      {c.order
                        ? `${c.order.style_id} · ${c.order.buyer} (SMV ${c.smv})`
                        : 'No active style loaded'}
                    </div>
                  </div>
                  <span className={`rounded-full border px-2.5 py-1 text-[10px] font-extrabold tracking-wider ${pillCls}`}>
                    {statusLabel}
                  </span>
                </div>

                {/* Big Output vs Target */}
                <div className="mt-5 rounded-xl bg-slate-950/80 p-3.5">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {c.isIdle ? 'Line Status' : 'Output / Cum. Target'}
                      </div>
                      {c.isIdle ? (
                        <div className="mt-0.5 text-lg font-bold text-slate-400">Idle · No target</div>
                      ) : (
                        <div className="tnum mt-0.5 flex items-baseline gap-1.5">
                          <span className="text-3xl font-black text-white">
                            {c.hasLogs ? fmtInt(c.goodQty) : 'No data'}
                          </span>
                          <span className="text-sm font-bold text-slate-400">
                            / {fmtInt(c.toDateTarget)}
                          </span>
                        </div>
                      )}
                      {c.cumVariance !== null && (
                        <div
                          className={`tnum mt-0.5 text-[11px] font-bold ${
                            c.cumVariance >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          Cum. Variance: {c.cumVariance >= 0 ? `+${fmtInt(c.cumVariance)}` : fmtInt(c.cumVariance)} pcs
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Achieved
                      </div>
                      <div
                        className={`tnum text-2xl font-black ${
                          c.tone === 'green'
                            ? 'text-emerald-400'
                            : c.tone === 'amber'
                              ? 'text-amber-400'
                              : c.tone === 'red'
                                ? 'text-rose-400'
                                : 'text-slate-500'
                        }`}
                      >
                        {c.achievementPct !== null ? fmtPct(c.achievementPct, 0) : 'No data'}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                    {c.achievementPct !== null && (
                      <div
                        className={`h-full rounded-full transition-all ${
                          c.tone === 'green'
                            ? 'bg-emerald-400'
                            : c.tone === 'amber'
                              ? 'bg-amber-400'
                              : c.tone === 'red'
                                ? 'bg-rose-500'
                                : 'bg-slate-600'
                        }`}
                        style={{ width: `${Math.min(100, c.achievementPct)}%` }}
                      />
                    )}
                  </div>
                </div>

                {/* Metrics Strip */}
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-slate-800/70 p-2">
                    <div className="text-[10px] font-semibold text-slate-400">Net Eff</div>
                    <div className="tnum mt-0.5 text-sm font-extrabold text-emerald-300">
                      {c.hasLogs ? fmtPct(c.netEff) : 'No data'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-800/70 p-2">
                    <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-slate-400">
                      <Users className="h-3 w-3" /> MP
                    </div>
                    <div className="tnum mt-0.5 text-sm font-extrabold text-white">
                      {c.ops}+{c.hlp}
                    </div>
                  </div>
                  <div
                    className={`rounded-xl p-2 ${
                      c.hasQualityAlert ? 'bg-rose-900/70 text-rose-200' : 'bg-slate-800/70'
                    }`}
                  >
                    <div className="text-[10px] font-semibold text-slate-400">DHU / RFT</div>
                    <div className="tnum mt-0.5 text-sm font-extrabold">
                      {c.checked > 0 ? `${c.dhu.toFixed(1)}%` : 'No data'}
                    </div>
                  </div>
                </div>

                {/* Hourly Spark Bars (Cumulative variance vs cumulative target up to each hour) */}
                {c.sparkSlots.length > 0 && (
                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase text-slate-400">
                      <span>Hourly (Cum. Var)</span>
                      <span>Day {c.runDay} ({c.curvePct}% curve)</span>
                    </div>
                    <div className="grid grid-cols-6 gap-1">
                      {c.sparkSlots.map((sp) => (
                        <div
                          key={sp.slot}
                          className={`tnum rounded-lg border px-1 py-1 text-center ${
                            sp.tone === 'green'
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : sp.tone === 'amber'
                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                : 'border-rose-500/40 bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          <div className="text-[9px] opacity-80">{sp.slot}</div>
                          <div className="text-xs font-extrabold">{sp.qty}</div>
                          <div className="text-[9px] font-semibold">
                            {sp.varQty >= 0 ? `+${sp.varQty}` : sp.varQty}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer NPT / Alert Strip */}
              <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-2.5 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  <span className={c.hasNptAlert ? 'font-bold text-rose-400' : 'text-slate-400'}>
                    NPT: {c.nptMin}m
                    {c.latestNptReason ? ` (${c.latestNptReason})` : ''}
                  </span>
                </div>
                <span className="tnum text-[10px] font-bold text-slate-500">
                  {c.isIdle ? 'Idle · No Target' : `Full Day: ${fmtInt(c.fullDayTgt)}`}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
