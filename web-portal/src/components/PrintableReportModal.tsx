import React, { useMemo, useState } from 'react';
import { Printer, X } from 'lucide-react';
import type { EfficiencyBasis, ErpDataset } from '../types/erp';
import {
  calculateRampUp,
  computeCatchUpMetrics,
  computeMachinePoolStatus,
  computeWipBalances,
  dhuPct,
  earnedMinutes,
  effectiveManpower,
  entryWorkingHours,
  fmtInt,
  fmtNum,
  fmtPct,
  grossAvailableMinutes,
  grossEfficiencyPct,
  netAvailableMinutes,
  netEfficiencyPct,
  nptPct,
  peakPlanEffByTier,
  rftPct,
  standardPlanningLadder,
} from '../lib/ieFormulas';
import { TODAY_ISO } from '../data/seedData';

interface Props {
  data: ErpDataset;
  reportDate: string;
  efficiencyBasis?: EfficiencyBasis;
  onClose: () => void;
}

export const PrintableReportModal: React.FC<Props> = ({
  data,
  reportDate,
  efficiencyBasis = 'HELPER_INCLUSIVE',
  onClose,
}) => {
  const [factoryTitle, setFactoryTitle] = useState('GARMENTS MES — Factory Operations Report');
  const [incProd, setIncProd] = useState(true);
  const [incCatchUp, setIncCatchUp] = useState(true);
  const [incQc, setIncQc] = useState(true);
  const [incWip, setIncWip] = useState(true);
  const [incMachines, setIncMachines] = useState(true);

  const holidaySet = useMemo(() => new Set(data.holidays.map((h) => h.date)), [data.holidays]);
  const getSmv = (orderId: string) => data.standards.find((s) => s.order_style_id === orderId)?.smv ?? 18;
  const getShiftHours = (lineId: string, orderId: string) => {
    const plan = data.plans.find((p) => p.line_id === lineId && p.order_style_id === orderId);
    return plan ? (data.shifts.find((sh) => sh.id === plan.shift_id)?.net_hours ?? 10) : 10;
  };

  const prodSummary = useMemo(() => {
    return data.lines.map((line) => {
      const prod = data.production.filter((p) => p.line_id === line.id && p.date === reportDate);
      const good = prod.reduce((s, e) => s + e.good_qty, 0);
      let gross = 0;
      let totalHrs = 0;
      let mpHrs = 0;
      prod.forEach((e) => {
        const hrs = entryWorkingHours(e.hour_slot, getShiftHours(e.line_id, e.order_style_id), e.actual_hours);
        const m = effectiveManpower(e.operators, e.helpers, efficiencyBasis);
        gross += grossAvailableMinutes(m, hrs);
        totalHrs += hrs;
        mpHrs += m * hrs;
      });
      const npt = prod.reduce((s, e) => s + e.npt_min, 0);
      const net = netAvailableMinutes(gross, npt);
      const earned = prod.reduce((s, e) => s + earnedMinutes(e.good_qty, getSmv(e.order_style_id)), 0);
      const avgM = totalHrs > 0 ? mpHrs / totalHrs : effectiveManpower(line.std_operators, line.std_helpers, efficiencyBasis);
      return {
        lineCode: line.code,
        avgM,
        totalHrs,
        good,
        npt,
        grossEff: grossEfficiencyPct(earned, gross),
        netEff: netEfficiencyPct(earned, net),
        nptP: nptPct(npt, gross),
      };
    });
  }, [data, reportDate, efficiencyBasis]);

  const prodTotals = useMemo(() => {
    const totalGood = prodSummary.reduce((s, r) => s + r.good, 0);
    const totalNpt = prodSummary.reduce((s, r) => s + r.npt, 0);
    const active = prodSummary.filter((r) => r.totalHrs > 0);
    const avgNetEff = active.length > 0 ? active.reduce((s, r) => s + r.netEff, 0) / active.length : 0;
    return { totalGood, totalNpt, avgNetEff, activeCount: active.length };
  }, [prodSummary]);

  const catchUpRows = useMemo(() => {
    return data.plans.map((pl) => {
      const line = data.lines.find((l) => l.id === pl.line_id);
      const order = data.orders.find((o) => o.id === pl.order_style_id);
      const shift = data.shifts.find((s) => s.id === pl.shift_id);
      const std = data.standards.find((s) => s.id === pl.standard_id);
      const smv = std?.smv ?? 18;
      const eff = peakPlanEffByTier(order?.complexity, smv);
      const ladder = standardPlanningLadder(smv, Boolean(pl.is_repeat_style));
      const manpower = line ? effectiveManpower(line.std_operators, line.std_helpers, efficiencyBasis) : 35;
      const shiftHours = shift?.net_hours ?? 10;
      const ramp = calculateRampUp({
        orderQty: pl.qty,
        manpower,
        workingHours: shiftHours,
        targetEffPct: eff,
        smvMin: smv,
        learningCurve: ladder,
        startDate: pl.start_date,
        holidays: holidaySet,
        feedingTimeMin: pl.feeding_time_min ?? 0,
      });
      const plannedCumToDate = ramp.schedule
        .filter((d) => d.date <= reportDate)
        .reduce((s, d) => s + d.plannedPcs, 0);
      const planProd = data.production.filter(
        (p) => p.line_id === pl.line_id && p.order_style_id === pl.order_style_id && p.date <= reportDate,
      );
      const actualCumToDate = planProd.reduce((s, p) => s + p.good_qty, 0);
      const actualOnAsOfDate = planProd
        .filter((p) => p.date === reportDate)
        .reduce((s, p) => s + p.good_qty, 0);
      const metrics = computeCatchUpMetrics({
        planQty: pl.qty,
        startDate: pl.start_date,
        exFactory: order?.ex_factory ?? pl.projected_end,
        asOfIso: reportDate,
        plannedCumToDate,
        actualCumToDate,
        actualOnAsOfDate,
        manpower,
        shiftHours,
        targetEffPct: eff,
        smvMin: smv,
        holidays: holidaySet,
      });
      return {
        id: pl.id,
        line: line ? `Line ${line.code}` : pl.line_id,
        style: order?.style_id ?? pl.order_style_id,
        exFactory: order?.ex_factory ?? pl.projected_end,
        plannedCumToDate,
        actualCumToDate,
        variance: actualCumToDate - plannedCumToDate,
        metrics,
      };
    });
  }, [data, holidaySet, reportDate, efficiencyBasis]);

  const qcSummary = useMemo(() => {
    const scoped = data.qc.filter((q) => q.date === reportDate);
    const checked = scoped.reduce((s, q) => s + q.checked, 0);
    const pass = scoped.reduce((s, q) => s + q.pass_qty, 0);
    const alter = scoped.reduce((s, q) => s + q.alter_qty, 0);
    const reject = scoped.reduce((s, q) => s + q.reject_qty, 0);
    const defectMap: Record<string, number> = {};
    scoped.forEach((q) => {
      Object.entries(q.defects).forEach(([k, v]) => {
        defectMap[k] = (defectMap[k] ?? 0) + v;
      });
    });
    const totalDefects = Object.values(defectMap).reduce((a, b) => a + b, 0);
    const topDefects = Object.entries(defectMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    return {
      checked,
      pass,
      alter,
      reject,
      rft: rftPct(pass, checked),
      dhu: dhuPct(totalDefects, checked),
      topDefects,
    };
  }, [data.qc, reportDate]);

  const wipRows = useMemo(() => {
    return data.orders
      .filter((o) => o.status !== 'Completed')
      .map((o) => {
        const logs = data.wipLogs.filter((w) => w.order_style_id === o.id);
        const sumStage = (st: string) => logs.filter((w) => w.stage === st).reduce((s, w) => s + w.qty, 0);
        const cut = sumStage('CUTTING');
        const input = sumStage('INPUT');
        const sewing = data.production
          .filter((p) => p.order_style_id === o.id)
          .reduce((s, p) => s + p.good_qty, 0);
        const finishing = sumStage('FINISHING');
        const packing = sumStage('PACKING');
        const shipment = sumStage('SHIPMENT');
        const rejectQty = data.qc
          .filter((q) => q.order_style_id === o.id)
          .reduce((s, q) => s + q.reject_qty, 0);
        const bal = computeWipBalances({
          orderQty: o.qty,
          cut,
          input,
          sewing,
          finishing,
          packing,
          shipment,
          rejectQty,
        });
        return { order: o, cut, input, sewing, finishing, packing, shipment, rejectQty, bal };
      });
  }, [data.orders, data.wipLogs, data.production, data.qc]);

  const machineAlerts = useMemo(() => {
    const obDemand = new Map<string, number>();
    data.plans
      .filter((pl) => pl.projected_end >= TODAY_ISO)
      .forEach((pl) => {
        data.operations
          .filter((op) => op.standard_id === pl.standard_id)
          .forEach((op) => {
            const k = op.machine.trim().toUpperCase();
            if (!k || k === 'MANUAL' || k === 'HELPER') return;
            obDemand.set(k, (obDemand.get(k) ?? 0) + op.workers);
          });
      });

    return data.machinePool
      .map((asset) => {
        const auto = asset.category === 'MACHINE' ? obDemand.get(asset.machine_type.trim().toUpperCase()) ?? 0 : 0;
        const st = computeMachinePoolStatus({
          totalQty: asset.total_qty,
          inMaintenanceQty: asset.in_maintenance_qty,
          obAutoDemand: auto,
          manualAllocatedQty: asset.allocated_manual_qty,
        });
        return { asset, st };
      })
      .filter((x) => x.st.isShortage || x.st.utilizationPct >= 85 || x.asset.in_maintenance_qty > 0);
  }, [data.machinePool, data.plans, data.operations]);

  return (
    <div className="print-portal-root fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4">
      <div className="print-sheet flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Non-printable Controls Bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-slate-800">Include Sections:</span>
            {[
              ['Production', incProd, setIncProd],
              ['Catch-Up', incCatchUp, setIncCatchUp],
              ['Quality', incQc, setIncQc],
              ['WIP Pipeline', incWip, setIncWip],
              ['Machine Pool', incMachines, setIncMachines],
            ].map(([label, val, setter]) => (
              <label key={label as string} className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={val as boolean}
                  onChange={(e) => (setter as React.Dispatch<React.SetStateAction<boolean>>)(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600"
                />
                {label as string}
              </label>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white shadow-sm hover:bg-[#06636D]"
            >
              <Printer className="h-4 w-4" /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print preview"
              className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet Content */}
        <div className="flex-1 space-y-6 overflow-y-auto p-6 sm:p-8">
          {/* Report Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
            <div className="flex-1">
              <input
                value={factoryTitle}
                onChange={(e) => setFactoryTitle(e.target.value)}
                className="w-full border-none bg-transparent text-xl font-extrabold tracking-tight text-slate-900 outline-none focus:ring-1 focus:ring-teal-500 print:p-0"
              />
              <div className="mt-1 text-xs text-slate-500">
                Industrial Engineering, Production Planning &amp; Floor Control Executive Briefing
              </div>
            </div>
            <div className="text-right text-xs">
              <div className="font-bold text-slate-900">Report Date: {reportDate}</div>
              <div className="text-[11px] text-slate-500">
                Generated: {new Date().toLocaleString()}
              </div>
            </div>
          </div>

          {/* Section 1: Daily Production */}
          {incProd && (
            <section className="print-avoid-break space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-teal-800">
                  1. Daily Sewing Production &amp; Efficiency ({reportDate})
                </h4>
                <span className="tnum text-xs font-bold text-slate-700">
                  Total Output: {prodTotals.activeCount > 0 ? `${fmtInt(prodTotals.totalGood)} pcs` : 'No data'} · Avg Net Eff:{' '}
                  {prodTotals.activeCount > 0 ? fmtPct(prodTotals.avgNetEff) : 'No data'} · NPT: {prodTotals.totalNpt}m
                </span>
              </div>
              <table className="w-full border-collapse border border-slate-300 text-left text-[11px]">
                <thead className="bg-slate-100 text-[10px] font-bold uppercase text-slate-700">
                  <tr>
                    <th className="border border-slate-300 px-2.5 py-1.5">Line</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Avg MP (M)</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Good Qty</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Gross Eff%</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Net Eff%</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">NPT (min / %)</th>
                  </tr>
                </thead>
                <tbody>
                  {prodSummary.map((r) => (
                    <tr key={r.lineCode}>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-bold">Line {r.lineCode}</td>
                      <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right">{fmtNum(r.avgM, 1)}</td>
                      <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right font-bold">
                        {r.totalHrs > 0 ? fmtInt(r.good) : 'No data'}
                      </td>
                      <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right">
                        {r.totalHrs > 0 ? fmtPct(r.grossEff) : 'No data'}
                      </td>
                      <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right font-bold">
                        {r.totalHrs > 0 ? fmtPct(r.netEff) : 'No data'}
                      </td>
                      <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right">
                        {r.totalHrs > 0 ? `${r.npt}m (${fmtPct(r.nptP)})` : 'No data'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {/* Section 2: Plan vs Actual Catch-Up */}
          {incCatchUp && (
            <section className="print-avoid-break space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-teal-800">
                2. Plan vs Actual &amp; Catch-Up Status (As of {reportDate})
              </h4>
              <table className="w-full border-collapse border border-slate-300 text-left text-[11px]">
                <thead className="bg-slate-100 text-[10px] font-bold uppercase text-slate-700">
                  <tr>
                    <th className="border border-slate-300 px-2.5 py-1.5">Line / Style</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">Ex-Factory</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Plan Cum</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Actual Cum</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Variance</th>
                    <th className="border border-slate-300 px-2.5 py-1.5 text-right">Req / Day</th>
                    <th className="border border-slate-300 px-2.5 py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {catchUpRows.map((r) => (
                    <tr key={r.id}>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-bold">
                        {r.line} · {r.style}
                      </td>
                      <td className="tnum border border-slate-300 px-2.5 py-1.5">{r.exFactory}</td>
                      <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right">{fmtInt(r.plannedCumToDate)}</td>
                      <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right font-bold">{fmtInt(r.actualCumToDate)}</td>
                      <td className={`tnum border border-slate-300 px-2.5 py-1.5 text-right font-bold ${r.variance < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                        {r.variance >= 0 ? `+${fmtInt(r.variance)}` : fmtInt(r.variance)}
                      </td>
                      <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right">
                        {fmtInt(r.metrics.requiredPerDay)} pcs
                        {r.metrics.extraOtHoursPerDay > 0 ? ` (+${r.metrics.extraOtHoursPerDay}h OT)` : ''}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-bold">{r.metrics.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {/* Section 3: Quality Summary */}
          {incQc && (
            <section className="print-avoid-break space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-teal-800">
                3. Quality Control Summary ({reportDate})
              </h4>
              <div className="grid grid-cols-4 gap-2 text-center text-[11px]">
                <div className="rounded border border-slate-300 p-2">
                  <div className="text-[10px] text-slate-500">Checked</div>
                  <div className="tnum font-extrabold text-slate-900">
                    {qcSummary.checked > 0 ? `${fmtInt(qcSummary.checked)} pcs` : 'No data'}
                  </div>
                </div>
                <div className="rounded border border-slate-300 p-2">
                  <div className="text-[10px] text-slate-500">RFT %</div>
                  <div className="tnum font-extrabold text-emerald-700">
                    {qcSummary.checked > 0 ? fmtPct(qcSummary.rft) : 'No data'}
                  </div>
                </div>
                <div className="rounded border border-slate-300 p-2">
                  <div className="text-[10px] text-slate-500">DHU %</div>
                  <div className="tnum font-extrabold text-amber-700">
                    {qcSummary.checked > 0 ? fmtPct(qcSummary.dhu, 2) : 'No data'}
                  </div>
                </div>
                <div className="rounded border border-slate-300 p-2">
                  <div className="text-[10px] text-slate-500">Alter / Reject</div>
                  <div className="tnum font-extrabold text-slate-900">
                    {qcSummary.checked > 0 ? `${qcSummary.alter} / ${qcSummary.reject}` : 'No data'}
                  </div>
                </div>
              </div>
              {qcSummary.topDefects.length > 0 && (
                <div className="text-[11px] text-slate-700">
                  <strong>Top Defects:</strong>{' '}
                  {qcSummary.topDefects.map(([k, v]) => `${k} (${v})`).join(' · ')}
                </div>
              )}
            </section>
          )}

          {/* Section 4: WIP Pipeline */}
          {incWip && (
            <section className="print-avoid-break space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-teal-800">
                4. End-to-End Factory WIP Pipeline
              </h4>
              <table className="w-full border-collapse border border-slate-300 text-left text-[11px]">
                <thead className="bg-slate-100 text-[10px] font-bold uppercase text-slate-700">
                  <tr>
                    <th className="border border-slate-300 px-2 py-1.5">Style / PO</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Order</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Cut</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Input</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Sewn</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Finish</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Pack</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Ship</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Cut→Ship</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">Floor WIP</th>
                  </tr>
                </thead>
                <tbody>
                  {wipRows.map((r) => (
                    <tr key={r.order.id}>
                      <td className="border border-slate-300 px-2 py-1.5 font-bold">
                        {r.order.style_id} ({r.order.po_no})
                      </td>
                      <td className="tnum border border-slate-300 px-2 py-1.5 text-right">{fmtInt(r.order.qty)}</td>
                      <td className={`tnum border border-slate-300 px-2 py-1.5 text-right ${r.bal.isExcessCut ? 'font-bold text-amber-800' : ''}`}>
                        {fmtInt(r.cut)}{r.bal.isExcessCut ? ` (${fmtPct(r.bal.cutPct, 0)})` : ''}
                      </td>
                      <td className="tnum border border-slate-300 px-2 py-1.5 text-right">{fmtInt(r.input)}</td>
                      <td className="tnum border border-slate-300 px-2 py-1.5 text-right font-bold">{fmtInt(r.sewing)}</td>
                      <td className="tnum border border-slate-300 px-2 py-1.5 text-right">{fmtInt(r.finishing)}</td>
                      <td className="tnum border border-slate-300 px-2 py-1.5 text-right">{fmtInt(r.packing)}</td>
                      <td className="tnum border border-slate-300 px-2 py-1.5 text-right">{fmtInt(r.shipment)}</td>
                      <td className="tnum border border-slate-300 px-2 py-1.5 text-right">
                        {r.cut > 0 ? fmtPct(r.bal.cutToShipPct, 1) : '—'}
                        {r.bal.rejectQty > 0 ? ` (${r.bal.rejectQty} rej)` : ''}
                      </td>
                      <td className="tnum border border-slate-300 px-2 py-1.5 text-right font-bold text-teal-800">
                        {fmtInt(r.bal.totalFactoryWip)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {/* Section 5: Machine & Folder Pool Alerts */}
          {incMachines && (
            <section className="print-avoid-break space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-teal-800">
                5. Machine &amp; Folder Pool Watchlist (Shortages, Tight ≥85% &amp; Maintenance)
              </h4>
              {machineAlerts.length > 0 ? (
                <table className="w-full border-collapse border border-slate-300 text-left text-[11px]">
                  <thead className="bg-slate-100 text-[10px] font-bold uppercase text-slate-700">
                    <tr>
                      <th className="border border-slate-300 px-2.5 py-1.5">Code / Name</th>
                      <th className="border border-slate-300 px-2.5 py-1.5">Category</th>
                      <th className="border border-slate-300 px-2.5 py-1.5 text-right">Avail / Total</th>
                      <th className="border border-slate-300 px-2.5 py-1.5 text-right">Maint.</th>
                      <th className="border border-slate-300 px-2.5 py-1.5 text-right">Demand</th>
                      <th className="border border-slate-300 px-2.5 py-1.5 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {machineAlerts.map(({ asset, st }) => (
                      <tr key={asset.id}>
                        <td className="border border-slate-300 px-2.5 py-1.5 font-bold">
                          {asset.code} — {asset.name}
                        </td>
                        <td className="border border-slate-300 px-2.5 py-1.5">{asset.category}</td>
                        <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right">
                          {st.availableQty} / {asset.total_qty}
                        </td>
                        <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right">{asset.in_maintenance_qty}</td>
                        <td className="tnum border border-slate-300 px-2.5 py-1.5 text-right">{st.effectiveDemand}</td>
                        <td className={`tnum border border-slate-300 px-2.5 py-1.5 text-right font-bold ${st.isShortage ? 'text-red-700' : 'text-amber-700'}`}>
                          {st.surplusOrShortage > 0 ? `+${st.surplusOrShortage}` : st.surplusOrShortage}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="text-[11px] text-emerald-700">
                  All machines and folders are operational with sufficient surplus capacity.
                </div>
              )}
            </section>
          )}

          {/* Sign-off Footer */}
          <div className="print-avoid-break grid grid-cols-3 gap-6 pt-8 text-center text-[11px] text-slate-600">
            <div>
              <div className="border-t border-slate-400 pt-1.5 font-bold text-slate-800">
                Prepared By (IE / Planning)
              </div>
            </div>
            <div>
              <div className="border-t border-slate-400 pt-1.5 font-bold text-slate-800">
                Checked By (Production Manager)
              </div>
            </div>
            <div>
              <div className="border-t border-slate-400 pt-1.5 font-bold text-slate-800">
                Approved By (Factory GM / DGM)
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
