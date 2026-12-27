import React, { useMemo } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { Download } from 'lucide-react';
import type { ErpDataset } from '../types/erp';
import {
  achievementTone,
  alterPct,
  dailyTarget,
  dhuPct,
  directManpower,
  earnedMinutes,
  entryWorkingHours,
  fmtInt,
  fmtNum,
  fmtPct,
  grossAvailableMinutes,
  grossEfficiencyPct,
  hourlyTarget,
  isFullDaySlot,
  netAvailableMinutes,
  netEfficiencyPct,
  nptPct,
  rejectPct,
  rftPct,
  standardPeakPlanEffPct,
  standardPlanningLadder,
  workingDaysBetweenIso,
} from '../lib/ieFormulas';
import { downloadCsv } from '../lib/exportCsv';
import { TODAY_ISO } from '../data/seedData';
import { StatusBadge } from '../components/StatusBadge';

export const ReportsPage: React.FC<{ data: ErpDataset }> = ({ data }) => {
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
    const std = data.standards.find((s) => s.order_style_id === orderId);
    return std ? std.target_eff : standardPeakPlanEffPct(getSmv(orderId));
  };

  const getShiftHours = (lineId: string, orderId: string) => {
    const plan = data.plans.find((p) => p.line_id === lineId && p.order_style_id === orderId);
    return plan ? (data.shifts.find((sh) => sh.id === plan.shift_id)?.net_hours ?? 10) : 10;
  };

  const lineSummary = useMemo(
    () =>
      data.lines.map((line) => {
        const prod = data.production.filter((p) => p.line_id === line.id && p.date === TODAY_ISO);
        const qc = data.qc.filter((q) => q.line_id === line.id && q.date === TODAY_ISO);
        const good = prod.reduce((s, e) => s + e.good_qty, 0);
        let totalHours = 0;
        let opHours = 0;
        let hlpHours = 0;
        let gross = 0;
        prod.forEach((e) => {
          const hrs = entryWorkingHours(e.hour_slot, getShiftHours(e.line_id, e.order_style_id));
          totalHours += hrs;
          opHours += e.operators * hrs;
          hlpHours += e.helpers * hrs;
          gross += grossAvailableMinutes(directManpower(e.operators, e.helpers), hrs);
        });
        const ops = totalHours > 0 ? Number((opHours / totalHours).toFixed(1)) : line.std_operators;
        const hlp = totalHours > 0 ? Number((hlpHours / totalHours).toFixed(1)) : line.std_helpers;
        const m = Number(directManpower(ops, hlp).toFixed(1));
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
    [data],
  );

  const hasAnyDailySummary = useMemo(
    () => lineSummary.some((r) => Boolean(r.dailyRow)),
    [lineSummary],
  );

  const paretoData = useMemo(() => {
    const counts: Record<string, number> = {};
    data.qc.forEach((q) => {
      Object.entries(q.defects).forEach(([k, v]) => {
        counts[k] = (counts[k] ?? 0) + v;
      });
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));
  }, [data.qc]);

  const handleExport = () => {
    downloadCsv(`garments_mes_daily_report_${TODAY_ISO}.csv`, [
      ['Line', 'Ops', 'Helpers', 'Total M', 'Good Qty', 'Gross Eff%', 'Net Eff%', 'NPT min', 'NPT%', 'Checked', 'DHU%', 'RFT%', 'Alter%', 'Reject%'],
      ...lineSummary.map((r) => [
        `Line ${r.line.code}`, r.ops, r.hlp, r.m, r.good,
        fmtNum(r.grossEff), fmtNum(r.netEff), r.npt, fmtNum(r.nptP),
        r.checked, fmtNum(r.dhu), fmtNum(r.rft), fmtNum(r.alter), fmtNum(r.reject),
      ]),
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Management Reporting</div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Daily Production &amp; Quality Report</h2>
          <p className="text-xs text-slate-500">
            Helper-inclusive manpower (M = op + hlp) · Gross vs Net Efficiency · DHU, RFT, Alter/Reject &amp; Top 5 Defect Pareto.
          </p>
        </div>

        <button
          onClick={handleExport}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white hover:bg-[#06636D]"
        >
          <Download className="h-4 w-4" /> Export CSV
        </button>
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
                <td className="tnum px-4 py-3 font-semibold">{fmtInt(r.good)} pcs</td>
                <td className="tnum px-4 py-3">{fmtPct(r.grossEff)}</td>
                <td className="tnum px-4 py-3 font-bold text-emerald-700">{fmtPct(r.netEff)}</td>
                <td className="tnum px-4 py-3">{r.npt}m ({fmtPct(r.nptP)})</td>
                <td className="tnum px-4 py-3">
                  <StatusBadge label={fmtPct(r.dhu, 2)} tone={r.dhu > 8 ? 'danger' : 'success'} />
                </td>
                <td className="tnum px-4 py-3 font-semibold">{r.checked ? fmtPct(r.rft) : '—'}</td>
                <td className="tnum px-4 py-3 text-slate-600">{r.checked ? `${fmtPct(r.alter)} / ${fmtPct(r.reject)}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Hourly Traffic Light Matrix */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-bold text-slate-900">Hourly Traffic-Light Achievement Matrix</h3>
        <p className="mb-4 text-xs text-slate-500">≥95% Green · 85–94.9% Amber · &lt;85% Red Deficit</p>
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
                (p) => p.line_id === line.id && isFullDaySlot(p.hour_slot) && p.date === TODAY_ISO,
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
                if (plan && plan.start_date <= TODAY_ISO) {
                  const wd = workingDaysBetweenIso(plan.start_date, TODAY_ISO, holidaySet);
                  const ladder = standardPlanningLadder(smv, Boolean(plan.is_repeat_style));
                  if (wd >= 1 && ladder.length > 0) {
                    curvePct = ladder[Math.min(wd - 1, ladder.length - 1)];
                  }
                }
                const tgt = Math.max(
                  1,
                  dailyTarget(
                    directManpower(primaryDaily.operators, primaryDaily.helpers),
                    shiftHours,
                    getEff(primaryDaily.order_style_id),
                    curvePct,
                    smv,
                  ),
                );
                const pct = (dailyQty / tgt) * 100;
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
                    title={`Daily Total Target: ${tgt} pcs (${curvePct}% curve, ${shiftHours}h shift)`}
                  >
                    <div className="font-bold">{dailyQty}</div>
                    <div className="text-[10px]">{fmtPct(pct, 0)}</div>
                  </div>
                );
              }
              return (
                <tr key={line.id}>
                  <td className="py-2.5 text-left font-bold text-slate-900">Line {line.code}</td>
                  {slots.map((slot) => {
                    const e = data.production.find(
                      (p) =>
                        p.line_id === line.id &&
                        !isFullDaySlot(p.hour_slot) &&
                        p.hour_slot === slot &&
                        p.date === TODAY_ISO,
                    );
                    if (!e) return <td key={slot} className="px-2 py-2 text-slate-300">—</td>;
                    const smv = getSmv(e.order_style_id);
                    const plan = data.plans.find((pl) => pl.line_id === line.id && pl.order_style_id === e.order_style_id);
                    const shiftHours = plan
                      ? (data.shifts.find((sh) => sh.id === plan.shift_id)?.net_hours ?? 10)
                      : 10;
                    let curvePct = 100;
                    if (plan && plan.start_date <= TODAY_ISO) {
                      const wd = workingDaysBetweenIso(plan.start_date, TODAY_ISO, holidaySet);
                      const ladder = standardPlanningLadder(smv, Boolean(plan.is_repeat_style));
                      if (wd >= 1 && ladder.length > 0) {
                        curvePct = ladder[Math.min(wd - 1, ladder.length - 1)];
                      }
                    }
                    const tgt = Math.max(
                      1,
                      hourlyTarget(directManpower(e.operators, e.helpers), shiftHours, getEff(e.order_style_id), curvePct, smv),
                    );
                    const pct = (e.good_qty / tgt) * 100;
                    const tone = achievementTone(pct);
                    const cls = tone === 'green' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : tone === 'amber' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-red-50 text-red-700 border-red-200';
                    return (
                      <td key={slot} className="px-1.5 py-2" title={`Target: ${tgt} pcs (${curvePct}% curve, ${shiftHours}h shift)`}>
                        <div className={`tnum rounded-lg border px-2 py-1.5 ${cls}`}>
                          <div className="font-bold">{e.good_qty}</div>
                          <div className="text-[10px]">{fmtPct(pct, 0)}</div>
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
        <h3 className="text-sm font-bold text-slate-900">Top 5 Defect Pareto</h3>
        <p className="mb-4 text-xs text-slate-500">Aggregated across logged QC inspections</p>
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
      </div>
    </div>
  );
};
