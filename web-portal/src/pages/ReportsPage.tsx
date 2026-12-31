import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { Calendar, ChevronLeft, ChevronRight, Download, Factory, Printer, ShieldCheck, Target, Users } from 'lucide-react';
import type { EfficiencyBasis, ErpDataset } from '../types/erp';
import {
  achievementTone,
  activeLineDailyTarget,
  addDaysIso,
  alterPct,
  dhuPct,
  earnedMinutes,
  effectiveManpower,
  entryWorkingHours,
  fmtInt,
  fmtNum,
  fmtPct,
  grossAvailableMinutes,
  grossEfficiencyPct,
  hourlyCumulativeVariance,
  hourlyTarget,
  isFullDaySlot,
  netAvailableMinutes,
  netEfficiencyPct,
  nptPct,
  peakPlanEffByTier,
  rejectPct,
  rftPct,
  standardPlanningLadder,
  workingDaysBetweenIso,
} from '../lib/ieFormulas';
import { downloadCsv } from '../lib/exportCsv';
import { TODAY_ISO } from '../data/seedData';
import { StatusBadge } from '../components/StatusBadge';
import { PastelKpiCard } from '../components/PastelKpiCard';
import { PrintableReportModal } from '../components/PrintableReportModal';

export const ReportsPage: React.FC<{ data: ErpDataset; efficiencyBasis?: EfficiencyBasis }> = ({
  data,
  efficiencyBasis = 'HELPER_INCLUSIVE',
}) => {
  const [selectedDate, setSelectedDate] = useState(TODAY_ISO);
  const [paretoScope, setParetoScope] = useState<'date' | 'all'>('date');
  const [showPrintModal, setShowPrintModal] = useState(false);
  // All 10 working hour slots (lunch 12:00-13:00 skipped)
  const slots = [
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
  const holidaySet = useMemo(() => new Set(data.holidays.map((h) => h.date)), [data.holidays]);
  const getSmv = (orderId: string) => data.standards.find((s) => s.order_style_id === orderId)?.smv ?? 18;
  const getEff = (orderId: string) => {
    const ord = data.orders.find((o) => o.id === orderId);
    return peakPlanEffByTier(ord?.complexity, getSmv(orderId));
  };

  const getShiftHours = (lineId: string, orderId: string) => {
    const plan = data.plans.find((p) => p.line_id === lineId && p.order_style_id === orderId);
    return plan ? (data.shifts.find((sh) => sh.id === plan.shift_id)?.net_hours ?? 10) : 10;
  };

  const lineSummary = useMemo(
    () =>
      data.lines.map((line) => {
        const prod = data.production.filter((p) => p.line_id === line.id && p.date === selectedDate);
        const qc = data.qc.filter((q) => q.line_id === line.id && q.date === selectedDate);
        const good = prod.reduce((s, e) => s + e.good_qty, 0);
        let totalHours = 0;
        let opHours = 0;
        let hlpHours = 0;
        let gross = 0;
        prod.forEach((e) => {
          const hrs = entryWorkingHours(e.hour_slot, getShiftHours(e.line_id, e.order_style_id), e.actual_hours);
          totalHours += hrs;
          opHours += e.operators * hrs;
          hlpHours += e.helpers * hrs;
          gross += grossAvailableMinutes(effectiveManpower(e.operators, e.helpers, efficiencyBasis), hrs);
        });
        const ops = totalHours > 0 ? Number((opHours / totalHours).toFixed(1)) : 0;
        const hlp = totalHours > 0 ? Number((hlpHours / totalHours).toFixed(1)) : 0;
        const m = totalHours > 0 ? Number(effectiveManpower(ops, hlp, efficiencyBasis).toFixed(1)) : 0;
        const npt = prod.reduce((s, e) => s + e.npt_min, 0);
        const net = netAvailableMinutes(gross, npt);
        const earned = prod.reduce((s, e) => s + earnedMinutes(e.good_qty, getSmv(e.order_style_id)), 0);
        const checked = qc.reduce((s, q) => s + q.checked, 0);
        const pass = qc.reduce((s, q) => s + q.pass_qty, 0);
        const alt = qc.reduce((s, q) => s + q.alter_qty, 0);
        const rej = qc.reduce((s, q) => s + q.reject_qty, 0);
        const defects = qc.reduce((s, q) => s + Object.values(q.defects).reduce((a, b) => a + b, 0), 0);
        const dailyRow = prod.find((p) => isFullDaySlot(p.hour_slot)) ?? null;
        return {
          line,
          ops,
          hlp,
          m,
          totalHours,
          good,
          npt,
          earnedMin: earned,
          netMin: net,
          dailyRow,
          grossEff: grossEfficiencyPct(earned, gross),
          netEff: netEfficiencyPct(earned, net),
          nptP: nptPct(npt, gross),
          checked,
          dhu: dhuPct(defects, checked),
          rft: rftPct(pass, checked),
          alter: alterPct(alt, checked),
          reject: rejectPct(rej, checked),
        };
      }),
    [data, selectedDate, efficiencyBasis],
  );

  const hasAnyDailySummary = useMemo(
    () => lineSummary.some((r) => Boolean(r.dailyRow)),
    [lineSummary],
  );

  const reportKpis = useMemo(() => {
    const totalGood = lineSummary.reduce((s, r) => s + r.good, 0);
    const activeProdRows = lineSummary.filter((r) => r.totalHours > 0);
    const totalM = activeProdRows.reduce((s, r) => s + r.m, 0);
    const totalEarned = activeProdRows.reduce((s, r) => s + r.earnedMin, 0);
    const totalNet = activeProdRows.reduce((s, r) => s + r.netMin, 0);
    const avgNetEff = netEfficiencyPct(totalEarned, totalNet);
    const totalChecked = lineSummary.reduce((s, r) => s + r.checked, 0);
    const weightedDhu =
      totalChecked > 0
        ? lineSummary.reduce((s, r) => s + r.dhu * r.checked, 0) / totalChecked
        : 0;
    const weightedRft =
      totalChecked > 0
        ? lineSummary.reduce((s, r) => s + r.rft * r.checked, 0) / totalChecked
        : 0;
    return {
      totalGood,
      totalM,
      hasProdOnDate: activeProdRows.length > 0,
      activeLinesCount: activeProdRows.length,
      activeEffCount: activeProdRows.filter((r) => r.netMin > 0).length,
      avgNetEff,
      totalChecked,
      weightedDhu,
      weightedRft,
    };
  }, [lineSummary]);

  const paretoData = useMemo(() => {
    const counts: Record<string, number> = {};
    const scopedQc =
      paretoScope === 'date' ? data.qc.filter((q) => q.date === selectedDate) : data.qc;
    scopedQc.forEach((q) => {
      Object.entries(q.defects).forEach(([k, v]) => {
        counts[k] = (counts[k] ?? 0) + v;
      });
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));
  }, [data.qc, paretoScope, selectedDate]);

  const handleExport = () => {
    downloadCsv(`garments_mes_daily_report_${selectedDate}.csv`, [
      ['Date', 'Line', 'Ops', 'Helpers', 'Total M', 'Good Qty', 'Gross Eff%', 'Net Eff%', 'NPT min', 'NPT%', 'Checked', 'DHU%', 'RFT%', 'Alter%', 'Reject%'],
      ...lineSummary.map((r) => [
        selectedDate, `Line ${r.line.code}`, r.ops, r.hlp, r.m, r.good,
        fmtNum(r.grossEff), fmtNum(r.netEff), r.npt, fmtNum(r.nptP),
        r.checked, fmtNum(r.dhu), fmtNum(r.rft), fmtNum(r.alter), fmtNum(r.reject),
      ]),
    ]);
  };

  return (
    <div className="space-y-6">
      <div className={showPrintModal ? 'no-print space-y-6' : 'space-y-6'}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Management Reporting</div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Daily Production &amp; Quality Report</h2>
          <p className="text-xs text-slate-500">
            Helper-inclusive manpower (M = op + hlp) · Gross vs Net Efficiency · DHU, RFT, Alter/Reject &amp; Top 5 Defect Pareto.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPrintModal(true)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-bold text-slate-800 shadow-sm hover:bg-slate-50"
          >
            <Printer className="h-4 w-4 text-teal-700" /> Printable PDF Report
          </button>
          <button
            onClick={handleExport}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white hover:bg-[#06636D]"
          >
            <Download className="h-4 w-4" /> Export CSV ({selectedDate})
          </button>
        </div>
      </div>

      {/* Date Picker Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-4 w-4 text-teal-700" />
          <span className="text-xs font-bold text-slate-700">Report Date:</span>
          <button
            type="button"
            onClick={() => setSelectedDate((d) => addDaysIso(d, -1))}
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            aria-label="Previous day"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) setSelectedDate(e.target.value);
            }}
            className="min-h-[36px] rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-900"
          />
          <button
            type="button"
            onClick={() => setSelectedDate((d) => addDaysIso(d, 1))}
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            aria-label="Next day"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          {selectedDate !== TODAY_ISO && (
            <button
              type="button"
              onClick={() => setSelectedDate(TODAY_ISO)}
              className="min-h-[36px] rounded-lg bg-slate-100 px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
            >
              Today
            </button>
          )}
        </div>
        <div className="text-xs text-slate-500">
          Showing logs &amp; QC for <strong className="text-slate-800">{selectedDate}</strong>
        </div>
      </div>

      {/* Pastel Executive Report KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <PastelKpiCard
          title="Total Output"
          value={reportKpis.hasProdOnDate ? `${fmtInt(reportKpis.totalGood)} pcs` : 'No data'}
          subtitle={
            reportKpis.hasProdOnDate
              ? `${reportKpis.activeLinesCount} active sewing line(s)`
              : 'No floor logs on selected date'
          }
          icon={<Factory className="h-5 w-5" />}
          tone="teal"
        />
        <PastelKpiCard
          title="Avg Net Efficiency"
          value={reportKpis.activeEffCount > 0 ? fmtPct(reportKpis.avgNetEff) : 'No data'}
          badge={
            reportKpis.activeEffCount === 0
              ? { label: 'No data', tone: 'neutral' }
              : {
                  label: reportKpis.avgNetEff >= 65 ? '● On Target' : '▲ Watch',
                  tone: reportKpis.avgNetEff >= 65 ? 'success' : 'warning',
                }
          }
          icon={<Target className="h-5 w-5" />}
          tone="amber"
        />
        <PastelKpiCard
          title="Quality (DHU %)"
          value={reportKpis.totalChecked > 0 ? fmtPct(reportKpis.weightedDhu, 2) : 'No data'}
          badge={
            reportKpis.totalChecked === 0
              ? { label: 'No data', tone: 'neutral' }
              : {
                  label: reportKpis.weightedDhu <= 5 ? '● Good' : '▲ Alert',
                  tone: reportKpis.weightedDhu <= 5 ? 'success' : 'danger',
                }
          }
          subtitle={
            reportKpis.totalChecked > 0
              ? `RFT ${fmtPct(reportKpis.weightedRft)} · ${fmtInt(reportKpis.totalChecked)} chk`
              : 'No inspections logged'
          }
          icon={<ShieldCheck className="h-5 w-5" />}
          tone="emerald"
        />
        <PastelKpiCard
          title="Total Direct Manpower"
          value={`${fmtInt(reportKpis.totalM)} M`}
          subtitle="Operators + Helpers combined"
          icon={<Users className="h-5 w-5" />}
          tone="indigo"
        />
      </div>

      {/* Line Efficiency & Quality Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Line</th>
              <th className="px-4 py-3">Manpower (Op+Hlp)</th>
              <th className="px-4 py-3">Good Output</th>
              <th className="px-4 py-3">Gross Eff.</th>
              <th className="px-4 py-3">Net Eff.</th>
              <th className="px-4 py-3">NPT</th>
              <th className="px-4 py-3">DHU %</th>
              <th className="px-4 py-3">RFT %</th>
              <th className="px-4 py-3">Alter / Reject</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lineSummary.map((r) => (
              <tr key={r.line.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-bold text-slate-900">Line {r.line.code}</td>
                <td className="tnum px-4 py-3">{r.ops} + {r.hlp} = <strong>{r.m}</strong></td>
                <td className="tnum px-4 py-3 font-semibold">
                  {r.totalHours > 0 ? `${fmtInt(r.good)} pcs` : <span className="font-normal text-slate-400">No data</span>}
                </td>
                <td className="tnum px-4 py-3">
                  {r.totalHours > 0 ? fmtPct(r.grossEff) : <span className="text-slate-400">No data</span>}
                </td>
                <td className="tnum px-4 py-3 font-bold text-emerald-700">
                  {r.totalHours > 0 ? fmtPct(r.netEff) : <span className="font-normal text-slate-400">No data</span>}
                </td>
                <td className="tnum px-4 py-3">
                  {r.totalHours > 0 ? `${r.npt}m (${fmtPct(r.nptP)})` : <span className="text-slate-400">No data</span>}
                </td>
                <td className="tnum px-4 py-3">
                  {r.checked > 0 ? (
                    <StatusBadge label={fmtPct(r.dhu, 2)} tone={r.dhu > 8 ? 'danger' : 'success'} />
                  ) : (
                    <StatusBadge label="No data" tone="neutral" />
                  )}
                </td>
                <td className="tnum px-4 py-3 font-semibold">
                  {r.checked > 0 ? fmtPct(r.rft) : <span className="font-normal text-slate-400">No data</span>}
                </td>
                <td className="tnum px-4 py-3 text-slate-600">
                  {r.checked > 0 ? `${fmtPct(r.alter)} / ${fmtPct(r.reject)}` : <span className="text-slate-400">No data</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Hourly Traffic Light Matrix */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-bold text-slate-900">Hourly Traffic-Light Matrix (Cumulative Variance)</h3>
        <p className="mb-4 text-xs text-slate-500">
          Each cell shows slot output &amp; cumulative variance vs cumulative target up to that hour · ≥95% Green · 85–94.9% Amber · &lt;85% Red Deficit
        </p>
        <table className="w-full text-center text-xs">
          <thead>
            <tr className="text-[10px] font-bold uppercase text-slate-500">
              <th className="py-2 text-left">Line</th>
              {slots.map((s) => <th key={s} className="px-2 py-2">{s.slice(0, 5)}</th>)}
              {hasAnyDailySummary && <th className="px-2 py-2 text-teal-700">Daily</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.lines.map((line) => {
              const dailyEntries = data.production.filter(
                (p) => p.line_id === line.id && isFullDaySlot(p.hour_slot) && p.date === selectedDate,
              );
              const dailyQty = dailyEntries.reduce((s, e) => s + e.good_qty, 0);
              const primaryDaily = dailyEntries[0];
              let dailyBadge: React.ReactNode = <span className="text-slate-300">—</span>;
              if (primaryDaily) {
                const smv = getSmv(primaryDaily.order_style_id);
                const plan = data.plans.find(
                  (pl) => pl.line_id === line.id && pl.order_style_id === primaryDaily.order_style_id,
                );
                const shiftHours = getShiftHours(line.id, primaryDaily.order_style_id);
                let curvePct = 100;
                if (plan && plan.start_date <= selectedDate) {
                  const wd = workingDaysBetweenIso(plan.start_date, selectedDate, holidaySet);
                  const ladder = standardPlanningLadder(smv, Boolean(plan.is_repeat_style));
                  if (wd >= 1 && ladder.length > 0) {
                    curvePct = ladder[Math.min(wd - 1, ladder.length - 1)];
                  }
                }
                const tgt = activeLineDailyTarget({
                  hasAllocation: Boolean(plan),
                  manpower: effectiveManpower(primaryDaily.operators, primaryDaily.helpers, efficiencyBasis),
                  workingHours: shiftHours,
                  targetEffPct: getEff(primaryDaily.order_style_id),
                  curvePct,
                  smvMin: smv,
                });
                if (tgt <= 0) {
                  dailyBadge = (
                    <div className="tnum rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-slate-600">
                      <div className="font-bold">{dailyQty}</div>
                      <div className="text-[10px]">No target</div>
                    </div>
                  );
                } else {
                  const pct = (dailyQty / tgt) * 100;
                  const variance = dailyQty - tgt;
                  const tone = achievementTone(pct);
                  const cls =
                    tone === 'green'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : tone === 'amber'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-red-50 text-red-700 border-red-200';
                  dailyBadge = (
                    <div
                      className={`tnum rounded-lg border px-2 py-1.5 ${cls}`}
                      title={`Daily Total Target: ${tgt} pcs · Variance: ${variance >= 0 ? '+' : ''}${variance} pcs (${curvePct}% curve, ${shiftHours}h shift)`}
                    >
                      <div className="font-bold">{dailyQty}</div>
                      <div className="text-[10px]">{variance >= 0 ? `+${variance}` : variance}</div>
                    </div>
                  );
                }
              }
              let runningCumActual = 0;
              return (
                <tr key={line.id}>
                  <td className="py-2.5 text-left font-bold text-slate-900">Line {line.code}</td>
                  {slots.map((slot) => {
                    const e = data.production.find(
                      (p) =>
                        p.line_id === line.id &&
                        !isFullDaySlot(p.hour_slot) &&
                        p.hour_slot === slot &&
                        p.date === selectedDate,
                    );
                    if (!e) return <td key={slot} className="px-2 py-2 text-slate-300">—</td>;
                    runningCumActual += e.good_qty;
                    const smv = getSmv(e.order_style_id);
                    const plan = data.plans.find((pl) => pl.line_id === line.id && pl.order_style_id === e.order_style_id);
                    const shiftHours = plan
                      ? (data.shifts.find((sh) => sh.id === plan.shift_id)?.net_hours ?? 10)
                      : 10;
                    let curvePct = 100;
                    if (plan && plan.start_date <= selectedDate) {
                      const wd = workingDaysBetweenIso(plan.start_date, selectedDate, holidaySet);
                      const ladder = standardPlanningLadder(smv, Boolean(plan.is_repeat_style));
                      if (wd >= 1 && ladder.length > 0) {
                        curvePct = ladder[Math.min(wd - 1, ladder.length - 1)];
                      }
                    }
                    const manpower = effectiveManpower(e.operators, e.helpers, efficiencyBasis);
                    const fullDayTgt = activeLineDailyTarget({
                      hasAllocation: Boolean(plan),
                      manpower,
                      workingHours: shiftHours,
                      targetEffPct: getEff(e.order_style_id),
                      curvePct,
                      smvMin: smv,
                    });
                    if (fullDayTgt <= 0) {
                      return (
                        <td key={slot} className="px-1.5 py-2" title={`Idle / unallocated · Slot output ${e.good_qty} pcs`}>
                          <div className="tnum rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-slate-600">
                            <div className="font-bold">{e.good_qty}</div>
                            <div className="text-[10px]">No target</div>
                          </div>
                        </td>
                      );
                    }
                    const perHrTgt = hourlyTarget(manpower, shiftHours, getEff(e.order_style_id), curvePct, smv);
                    const cumRes = hourlyCumulativeVariance({
                      cumActualUpToHour: runningCumActual,
                      perHourTarget: perHrTgt,
                      hourSlot: slot,
                      dailyCap: fullDayTgt,
                    });
                    const pct = cumRes.achievementPct ?? 0;
                    const tone = achievementTone(pct);
                    const cls = tone === 'green' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : tone === 'amber' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-red-50 text-red-700 border-red-200';
                    const varLabel = cumRes.variance >= 0 ? `+${cumRes.variance}` : `${cumRes.variance}`;
                    return (
                      <td
                        key={slot}
                        className="px-1.5 py-2"
                        title={`Hr ${cumRes.hourNumber ?? '-'}: Slot ${e.good_qty} pcs · Cum ${cumRes.cumActual} / Cum Target ${cumRes.cumTarget} (${varLabel} pcs, ${fmtPct(pct, 0)}) · ${curvePct}% curve`}
                      >
                        <div className={`tnum rounded-lg border px-2 py-1.5 ${cls}`}>
                          <div className="font-bold">{e.good_qty}</div>
                          <div className="text-[10px]">{varLabel}</div>
                        </div>
                      </td>
                    );
                  })}
                  {hasAnyDailySummary && <td className="px-1.5 py-2">{dailyBadge}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Defect Pareto Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Top 5 Defect Pareto</h3>
            <p className="text-xs text-slate-500">
              {paretoScope === 'date' ? `Inspections logged on ${selectedDate}` : 'Aggregated across all dates'}
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setParetoScope('date')}
              className={`min-h-[32px] rounded-lg px-3 ${paretoScope === 'date' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              {selectedDate}
            </button>
            <button
              type="button"
              onClick={() => setParetoScope('all')}
              className={`min-h-[32px] rounded-lg px-3 ${paretoScope === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              All Dates
            </button>
          </div>
        </div>
        {paretoData.length > 0 ? (
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={paretoData} layout="vertical" margin={{ left: 30 }}>
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={110} />
                <Tooltip />
                <Bar dataKey="count" fill="#D97706" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="rounded-xl bg-slate-50 py-10 text-center text-xs text-slate-400">
            No defect data logged for {selectedDate}. Switch to &quot;All Dates&quot; or pick another date.
          </div>
        )}
      </div>
      </div>

      {showPrintModal && (
        <PrintableReportModal
          data={data}
          reportDate={selectedDate}
          efficiencyBasis={efficiencyBasis}
          onClose={() => setShowPrintModal(false)}
        />
      )}
    </div>
  );
};
