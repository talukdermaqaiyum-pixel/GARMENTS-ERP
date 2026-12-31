import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Save } from 'lucide-react';
import type { EfficiencyBasis, ErpDataset, HourlyProduction } from '../types/erp';
import {
  FULL_DAY_SLOT,
  earnedMinutes,
  effectiveManpower,
  entryWorkingHours,
  fmtInt,
  fmtPct,
  grossAvailableMinutes,
  isFullDaySlot,
  netAvailableMinutes,
  netEfficiencyPct,
} from '../lib/ieFormulas';
import { NPT_REASON_CATALOG } from '../data/seedData';
import { sumOrderWipStageQty, validateProductionLineInput } from '../lib/orderLifecycle';

interface BulkRowDraft {
  orderId: string;
  goodQty: string;
  actualHours: string;
  operators: number;
  helpers: number;
  nptMin: number;
  nptReason: string;
  remarks: string;
  dirty: boolean;
}

export interface PlanTargetInfo {
  dailyTargetQty: number;
  shiftHours: number;
  curvePct: number;
  effPct: number;
  smv: number;
  isRepeat: boolean;
}

interface Props {
  data: ErpDataset;
  selectedDate: string;
  canWrite: boolean;
  offlineMode: boolean;
  efficiencyBasis?: EfficiencyBasis;
  getPlanTarget: (lineId: string, orderId: string, dateIso: string) => PlanTargetInfo;
  onSaveEntry: (
    entry: Omit<HourlyProduction, 'id' | 'version'>,
    editEntryId?: string,
    options?: { skipReload?: boolean },
  ) => Promise<boolean> | boolean | void;
  onBatchComplete?: () => Promise<void> | void;
}

const makeSyncId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `sync-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const DailyBulkSheet: React.FC<Props> = ({
  data,
  selectedDate,
  canWrite,
  offlineMode,
  efficiencyBasis = 'HELPER_INCLUSIVE',
  getPlanTarget,
  onSaveEntry,
  onBatchComplete,
}) => {
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, BulkRowDraft>>({});

  const pickDefaultOrder = (lineId: string) => {
    const activePlan =
      data.plans.find(
        (p) => p.line_id === lineId && p.start_date <= selectedDate && p.projected_end >= selectedDate,
      ) ?? data.plans.find((p) => p.line_id === lineId);
    return activePlan?.order_style_id ?? '';
  };

  useEffect(() => {
    const next: Record<string, BulkRowDraft> = {};
    data.lines.forEach((line) => {
      const existingDaily = data.production.find(
        (p) => p.line_id === line.id && p.date === selectedDate && isFullDaySlot(p.hour_slot),
      );
      if (existingDaily) {
        next[line.id] = {
          orderId: existingDaily.order_style_id,
          goodQty: String(existingDaily.good_qty),
          actualHours: existingDaily.actual_hours != null ? String(existingDaily.actual_hours) : '',
          operators: existingDaily.operators,
          helpers: existingDaily.helpers,
          nptMin: existingDaily.npt_min,
          nptReason: existingDaily.npt_reason_name ?? NPT_REASON_CATALOG[0],
          remarks: existingDaily.remarks ?? '',
          dirty: false,
        };
      } else {
        next[line.id] = {
          orderId: pickDefaultOrder(line.id),
          goodQty: '',
          actualHours: '',
          operators: line.std_operators,
          helpers: line.std_helpers,
          nptMin: 0,
          nptReason: NPT_REASON_CATALOG[0],
          remarks: '',
          dirty: false,
        };
      }
    });
    setDrafts(next);
    setNotice(null);
  }, [selectedDate, data.lines, data.plans, data.orders, data.production]);

  const updateRow = (lineId: string, patch: Partial<BulkRowDraft>) => {
    setNotice(null);
    setDrafts((prev) => {
      const cur = prev[lineId];
      if (!cur) return prev;
      return { ...prev, [lineId]: { ...cur, ...patch, dirty: true } };
    });
  };

  const findExistingDaily = (lineId: string, orderId: string) =>
    data.production.find(
      (p) =>
        p.line_id === lineId &&
        p.order_style_id === orderId &&
        p.date === selectedDate &&
        isFullDaySlot(p.hour_slot),
    );

  const countHourlyConflicts = (lineId: string, orderId: string) =>
    data.production.filter(
      (p) =>
        p.line_id === lineId &&
        p.order_style_id === orderId &&
        p.date === selectedDate &&
        !isFullDaySlot(p.hour_slot),
    ).length;

  const checkRowLineInput = (orderId: string, qtyNum: number, existingId?: string) => {
    const inputTotal = sumOrderWipStageQty(orderId, 'INPUT', data.wipLogs);
    const finishingTotal = sumOrderWipStageQty(orderId, 'FINISHING', data.wipLogs);
    const otherSewingTotal = data.production
      .filter((p) => p.order_style_id === orderId && p.id !== existingId)
      .reduce((sum, p) => sum + p.good_qty, 0);
    return validateProductionLineInput({
      goodQty: qtyNum,
      inputTotal,
      otherSewingTotal,
      finishingTotal,
      isUpdate: Boolean(existingId),
    });
  };

  const saveSingleRow = async (
    lineId: string,
    options?: { skipReload?: boolean },
  ): Promise<'saved' | 'invalid' | 'failed'> => {
    const row = drafts[lineId];
    if (!row || !row.orderId) return 'invalid';
    const isAllocated = data.plans.some(
      (p) => p.line_id === lineId && p.order_style_id === row.orderId,
    );
    if (!isAllocated) return 'invalid';
    if (countHourlyConflicts(lineId, row.orderId) > 0) return 'invalid';
    const qtyNum = row.goodQty.trim() === '' ? NaN : Number(row.goodQty);
    if (!Number.isFinite(qtyNum) || qtyNum < 0) return 'invalid';
    const rawHrs = row.actualHours.trim();
    let parsedHrs: number | null = null;
    if (rawHrs !== '') {
      const hrsNum = Number(rawHrs);
      if (!Number.isFinite(hrsNum) || hrsNum <= 0 || hrsNum > 24) return 'invalid';
      parsedHrs = Number(hrsNum.toFixed(2));
    }
    const info = getPlanTarget(lineId, row.orderId, selectedDate);
    const effectiveHrs = entryWorkingHours(FULL_DAY_SLOT, info.shiftHours, parsedHrs);
    const gross = grossAvailableMinutes(effectiveManpower(row.operators, row.helpers, efficiencyBasis), effectiveHrs);
    if (row.nptMin > gross) return 'invalid';

    const existing = findExistingDaily(lineId, row.orderId);
    const inputCheck = checkRowLineInput(row.orderId, qtyNum, existing?.id);
    if (!inputCheck.valid) return 'invalid';
    const ok = await onSaveEntry(
      {
        client_sync_id: makeSyncId(),
        line_id: lineId,
        order_style_id: row.orderId,
        date: selectedDate,
        hour_slot: FULL_DAY_SLOT,
        good_qty: Math.round(qtyNum),
        operators: Math.max(0, row.operators),
        helpers: Math.max(0, row.helpers),
        npt_min: Math.max(0, row.nptMin),
        npt_reason_name: row.nptMin > 0 ? row.nptReason : null,
        remarks: row.remarks.trim(),
        actual_hours: parsedHrs,
        sync_status: offlineMode ? 'PENDING' : 'SYNCED',
      },
      existing?.id,
      options,
    );
    return ok === false ? 'failed' : 'saved';
  };

  const handleSaveAll = async () => {
    if (!canWrite || saving) return;
    setSaving(true);
    let saved = 0;
    let skippedInvalid = 0;
    let failed = 0;
    try {
      for (const line of data.lines) {
        const row = drafts[line.id];
        if (!row || row.goodQty.trim() === '') continue;
        const existing = findExistingDaily(line.id, row.orderId);
        if (existing && !row.dirty) continue;
        const res = await saveSingleRow(line.id, { skipReload: true });
        if (res === 'saved') saved++;
        else if (res === 'failed') failed++;
        else skippedInvalid++;
      }
      if (saved > 0) {
        await onBatchComplete?.();
      }
      if (saved > 0) {
        const extras: string[] = [];
        if (skippedInvalid > 0) extras.push(`${skippedInvalid} invalid`);
        if (failed > 0) extras.push(`${failed} failed`);
        setNotice(
          `Saved ${saved} daily line ${saved === 1 ? 'entry' : 'entries'} for ${selectedDate}.` +
            (extras.length > 0 ? ` (${extras.join(', ')})` : ''),
        );
      } else if (failed > 0) {
        setNotice(`Failed to save ${failed} row(s). Check allocation or connection.`);
      } else if (skippedInvalid > 0) {
        setNotice(
          `No entries saved — ${skippedInvalid} row(s) blocked (insufficient Line Input WIP, hourly rows exist, NPT > gross minutes, or invalid qty).`,
        );
      } else {
        setNotice('Enter Good Qty on at least one line (or modify an existing row) before saving all.');
      }
    } finally {
      setSaving(false);
    }
  };

  const totals = useMemo(() => {
    let enteredLines = 0;
    let totalQty = 0;
    let totalTarget = 0;
    let totalEarned = 0;
    let totalNet = 0;
    data.lines.forEach((line) => {
      const row = drafts[line.id];
      if (!row || !row.orderId) return;
      const info = getPlanTarget(line.id, row.orderId, selectedDate);
      totalTarget += info.dailyTargetQty;
      const qty = row.goodQty.trim() === '' ? 0 : Math.max(0, Number(row.goodQty) || 0);
      if (row.goodQty.trim() !== '') {
        enteredLines++;
        totalQty += qty;
        const rawHrs = row.actualHours.trim();
        const hrsVal = rawHrs === '' ? null : Number(rawHrs);
        const effHrs = entryWorkingHours(
          FULL_DAY_SLOT,
          info.shiftHours,
          hrsVal != null && Number.isFinite(hrsVal) && hrsVal > 0 && hrsVal <= 24 ? hrsVal : null,
        );
        const gross = grossAvailableMinutes(effectiveManpower(row.operators, row.helpers, efficiencyBasis), effHrs);
        totalEarned += earnedMinutes(qty, info.smv);
        totalNet += netAvailableMinutes(gross, row.nptMin);
      }
    });
    return { enteredLines, totalQty, totalTarget, avgNetEff: netEfficiencyPct(totalEarned, totalNet) };
  }, [data.lines, drafts, selectedDate, getPlanTarget, efficiencyBasis]);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Daily Line-wise Bulk Entry ({selectedDate})
          </h3>
          <p className="text-[11px] text-slate-500">
            Enter end-of-day totals for all active lines at once. Saves as <code className="font-mono">FULL_DAY</code> summary (zero schema changes needed).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-lg bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600">
            Entered: <strong className="tnum text-slate-900">{totals.enteredLines}/{data.lines.length}</strong>
            {' · '}Total: <strong className="tnum text-slate-900">{fmtInt(totals.totalQty)} pcs</strong>
            {totals.enteredLines > 0 && (
              <>
                {' · '}Eff: <strong className="tnum text-emerald-700">{fmtPct(totals.avgNetEff)}</strong>
              </>
            )}
          </div>
          {canWrite && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveAll}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white hover:bg-[#06636D] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save All Entered Lines'}
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2.5 text-xs font-semibold text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-3 py-2.5">Line</th>
              <th className="px-3 py-2.5 min-w-[180px]">Style / PO</th>
              <th className="px-3 py-2.5 text-right">Plan Target</th>
              <th className="px-3 py-2.5 w-28">Good Qty</th>
              <th className="px-3 py-2.5 w-20">Hrs</th>
              <th className="px-3 py-2.5 w-20">Op</th>
              <th className="px-3 py-2.5 w-20">Hlp</th>
              <th className="px-3 py-2.5 w-24">NPT (m)</th>
              <th className="px-3 py-2.5 text-right">Net Eff%</th>
              <th className="px-3 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.lines.map((line) => {
              const row = drafts[line.id];
              if (!row) return null;
              const info = getPlanTarget(line.id, row.orderId, selectedDate);
              const existing = findExistingDaily(line.id, row.orderId);
              const hourlyConflict = countHourlyConflicts(line.id, row.orderId);
              const qtyNum = row.goodQty.trim() === '' ? 0 : Math.max(0, Number(row.goodQty) || 0);
              const rawHrs = row.actualHours.trim();
              const hrsNum = rawHrs === '' ? NaN : Number(rawHrs);
              const hrsBad = rawHrs !== '' && (!Number.isFinite(hrsNum) || hrsNum <= 0 || hrsNum > 24);
              const effHrs = entryWorkingHours(
                FULL_DAY_SLOT,
                info.shiftHours,
                !hrsBad && rawHrs !== '' ? hrsNum : null,
              );
              const m = effectiveManpower(row.operators, row.helpers, efficiencyBasis);
              const gross = grossAvailableMinutes(m, effHrs);
              const nptBad = row.nptMin > gross;
              const net = netAvailableMinutes(gross, row.nptMin);
              const eff = row.goodQty.trim() === '' ? 0 : netEfficiencyPct(earnedMinutes(qtyNum, info.smv), net);
              const hasQty = row.goodQty.trim() !== '';

              const assignedIds = new Set(
                data.plans.filter((p) => p.line_id === line.id).map((p) => p.order_style_id),
              );
              const assignedOrders = data.orders.filter((o) => assignedIds.has(o.id));
              const isAllocated = Boolean(row.orderId && assignedIds.has(row.orderId));
              const inputCheck =
                isAllocated && row.orderId
                  ? checkRowLineInput(row.orderId, hasQty ? qtyNum : 0, existing?.id)
                  : null;
              const lineInputBlocked = Boolean(
                isAllocated && inputCheck && ((hasQty && !inputCheck.valid) || inputCheck.inputTotal <= 0),
              );

              return (
                <tr key={line.id} className={existing ? 'bg-blue-50/30' : 'hover:bg-slate-50'}>
                  <td className="px-3 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                    <div>Line {line.code}</div>
                    <div className="text-[10px] font-normal text-slate-400">
                      {info.shiftHours}h · Std {line.std_operators}+{line.std_helpers}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <select
                      disabled={!canWrite || assignedOrders.length === 0}
                      value={isAllocated ? row.orderId : ''}
                      onChange={(e) => updateRow(line.id, { orderId: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-50 disabled:text-slate-400"
                    >
                      {assignedOrders.length > 0 ? (
                        assignedOrders.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.style_id} ({o.po_no})
                          </option>
                        ))
                      ) : (
                        <option value="">Not allocated (Idle)</option>
                      )}
                    </select>
                    {hourlyConflict > 0 && (
                      <div className="mt-1 flex items-center gap-1 text-[10px] font-bold text-red-700">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        Blocked: {hourlyConflict} hourly row{hourlyConflict > 1 ? 's' : ''} exist (delete hourly first)
                      </div>
                    )}
                    {isAllocated && inputCheck && (
                      <div
                        className={`mt-1 flex items-center gap-1 text-[10px] font-semibold ${
                          lineInputBlocked ? 'text-red-700' : 'text-slate-500'
                        }`}
                      >
                        {lineInputBlocked && <AlertTriangle className="h-3 w-3 shrink-0" />}
                        {inputCheck.inputTotal <= 0
                          ? 'No Line Input logged (log Cutting → Input in WIP)'
                          : !inputCheck.valid
                            ? `Exceeds Line Input (${fmtInt(inputCheck.availableLineWip)} pcs avail)`
                            : `Line WIP avail: ${fmtInt(inputCheck.availableLineWip)} pcs`}
                      </div>
                    )}
                  </td>
                  <td className="tnum px-3 py-2.5 text-right">
                    {isAllocated && info.dailyTargetQty > 0 ? (
                      <>
                        <div className="font-semibold text-slate-800">
                          {fmtInt(info.dailyTargetQty)} pcs
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {info.curvePct}% curve · {info.effPct}% eff
                        </div>
                      </>
                    ) : (
                      <div className="font-semibold text-slate-400">No target</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="number"
                      min={0}
                      disabled={!canWrite || !isAllocated}
                      placeholder={isAllocated ? '0' : '—'}
                      value={isAllocated ? row.goodQty : ''}
                      onChange={(e) => updateRow(line.id, { goodQty: e.target.value })}
                      className="tnum w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold disabled:bg-slate-50"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="number"
                      min={0.5}
                      max={24}
                      step={0.5}
                      disabled={!canWrite || !isAllocated}
                      placeholder={isAllocated ? String(info.shiftHours) : '—'}
                      value={isAllocated ? row.actualHours : ''}
                      onChange={(e) => updateRow(line.id, { actualHours: e.target.value })}
                      className={`tnum w-full rounded-lg border px-2 py-1.5 disabled:bg-slate-50 ${
                        hrsBad ? 'border-red-400 bg-red-50 text-red-700' : 'border-slate-200 bg-white'
                      }`}
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="number"
                      min={0}
                      disabled={!canWrite || !isAllocated}
                      value={row.operators}
                      onChange={(e) => updateRow(line.id, { operators: Math.max(0, Number(e.target.value)) })}
                      className="tnum w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 disabled:bg-slate-50"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="number"
                      min={0}
                      disabled={!canWrite || !isAllocated}
                      value={row.helpers}
                      onChange={(e) => updateRow(line.id, { helpers: Math.max(0, Number(e.target.value)) })}
                      className="tnum w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 disabled:bg-slate-50"
                    />
                  </td>
                  <td className="px-3 py-2.5">
                    <input
                      type="number"
                      min={0}
                      disabled={!canWrite || !isAllocated}
                      value={row.nptMin}
                      onChange={(e) => updateRow(line.id, { nptMin: Math.max(0, Number(e.target.value)) })}
                      className={`tnum w-full rounded-lg border px-2 py-1.5 disabled:bg-slate-50 ${
                        nptBad ? 'border-red-400 bg-red-50 text-red-700' : 'border-slate-200 bg-white'
                      }`}
                    />
                  </td>
                  <td className="tnum px-3 py-2.5 text-right">
                    {!isAllocated ? (
                      <span className="text-slate-300">—</span>
                    ) : nptBad ? (
                      <span className="text-[10px] font-bold text-red-600">NPT &gt; {gross}</span>
                    ) : hasQty ? (
                      <span className={`font-bold ${eff >= info.effPct ? 'text-emerald-700' : eff >= info.effPct * 0.85 ? 'text-amber-700' : 'text-red-700'}`}>
                        {fmtPct(eff)}
                      </span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {canWrite ? (
                      <button
                        type="button"
                        disabled={saving || !isAllocated || !hasQty || nptBad || hrsBad || !row.orderId || hourlyConflict > 0 || Boolean(inputCheck && !inputCheck.valid)}
                        onClick={async () => {
                          setSaving(true);
                          try {
                            const res = await saveSingleRow(line.id);
                            if (res === 'saved') {
                              setNotice(`Saved Line ${line.code} daily total for ${selectedDate}.`);
                            } else if (res === 'failed') {
                              setNotice(`Failed to save Line ${line.code}.`);
                            }
                          } finally {
                            setSaving(false);
                          }
                        }}
                        className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-3 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                          existing
                            ? 'border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                            : 'bg-[#162238] text-white hover:bg-slate-800'
                        }`}
                      >
                        <Save className="h-3 w-3" />
                        {existing ? 'Update' : 'Save'}
                      </button>
                    ) : (
                      <span className="text-[10px] text-slate-400">Read only</span>
                    )}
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
