import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { isAdminRole, type ErpDataset, type QcInspection, type UserRole } from '../types/erp';
import { addDaysIso, alterPct, dhuPct, fmtInt, fmtPct, rejectPct, rftPct } from '../lib/ieFormulas';
import { DEFECT_CATALOG, TODAY_ISO } from '../data/seedData';
import { StatusBadge } from '../components/StatusBadge';
import { PastelKpiCard } from '../components/PastelKpiCard';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddQc: (entry: Omit<QcInspection, 'id' | 'version'>, editEntryId?: string) => void;
  onDeleteQc: (id: string) => void;
}

interface DefectRow {
  id: string;
  type: string;
  count: number;
}

const QC_SLOTS = [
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
  'FULL_DAY',
];

export const QualityPage: React.FC<Props> = ({ data, role, onAddQc, onDeleteQc }) => {
  const canWrite = isAdminRole(role) || role === 'qc';
  const formRef = useRef<HTMLFormElement | null>(null);

  const [selectedDate, setSelectedDate] = useState(TODAY_ISO);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [lineId, setLineId] = useState(data.lines[0]?.id ?? '');
  const [orderId, setOrderId] = useState(() => {
    const firstLineId = data.lines[0]?.id ?? '';
    return data.plans.find((p) => p.line_id === firstLineId)?.order_style_id ?? '';
  });
  const [hourSlot, setHourSlot] = useState('14:00-15:00');
  const [checked, setChecked] = useState(200);
  const [alterQty, setAlterQty] = useState(8);
  const [rejectQty, setRejectQty] = useState(2);
  const [defectRows, setDefectRows] = useState<DefectRow[]>([
    { id: 'def-1', type: DEFECT_CATALOG[0], count: 12 },
  ]);

  // Table filters
  const [dateScope, setDateScope] = useState<'selected' | 'all'>('selected');
  const [filterLineId, setFilterLineId] = useState('ALL');

  const safeLineId = data.lines.some((l) => l.id === lineId) ? lineId : (data.lines[0]?.id ?? '');
  const selectedLine = data.lines.find((l) => l.id === safeLineId);

  const allocatedOrderIds = useMemo(
    () => new Set(data.plans.filter((p) => p.line_id === safeLineId).map((p) => p.order_style_id)),
    [data.plans, safeLineId],
  );
  const allocatedOrders = useMemo(
    () => data.orders.filter((o) => allocatedOrderIds.has(o.id)),
    [data.orders, allocatedOrderIds],
  );

  useEffect(() => {
    if (editingId) return;
    if (!orderId || !allocatedOrderIds.has(orderId)) {
      setOrderId(allocatedOrders[0]?.id ?? '');
    }
  }, [safeLineId, allocatedOrderIds, allocatedOrders, orderId, editingId]);

  const safeOrderId = allocatedOrderIds.has(orderId) ? orderId : (allocatedOrders[0]?.id ?? '');
  const isAllocatedToLine = Boolean(safeLineId && safeOrderId && allocatedOrderIds.has(safeOrderId));

  const editingEntry = useMemo(
    () => (editingId ? data.qc.find((q) => q.id === editingId) ?? null : null),
    [data.qc, editingId],
  );

  const lineSewingOutput = useMemo(
    () =>
      data.production
        .filter((p) => p.line_id === safeLineId && p.order_style_id === safeOrderId)
        .reduce((sum, p) => sum + p.good_qty, 0),
    [data.production, safeLineId, safeOrderId],
  );

  const alreadyCheckedExclSelf = useMemo(
    () =>
      data.qc
        .filter(
          (q) =>
            q.id !== editingId &&
            q.line_id === safeLineId &&
            q.order_style_id === safeOrderId,
        )
        .reduce((sum, q) => sum + q.checked, 0),
    [data.qc, editingId, safeLineId, safeOrderId],
  );

  const availableToInspect = Math.max(0, lineSewingOutput - alreadyCheckedExclSelf);
  const noSewingOutputYet = isAllocatedToLine && lineSewingOutput <= 0;
  const allOutputInspected =
    isAllocatedToLine && lineSewingOutput > 0 && availableToInspect === 0 && !editingId;
  const exceedsSewingOutput =
    isAllocatedToLine && lineSewingOutput > 0 && availableToInspect > 0 && checked > availableToInspect;

  const latestProductionSlot = useMemo(() => {
    const matches = data.production.filter(
      (p) => p.line_id === safeLineId && p.order_style_id === safeOrderId && p.date === selectedDate,
    );
    if (matches.length === 0) return null;
    const hourly = matches
      .filter((p) => p.hour_slot !== 'FULL_DAY' && QC_SLOTS.includes(p.hour_slot))
      .sort((a, b) => b.hour_slot.localeCompare(a.hour_slot));
    if (hourly.length > 0) return hourly[0].hour_slot;
    return matches.some((p) => p.hour_slot === 'FULL_DAY') ? 'FULL_DAY' : null;
  }, [data.production, safeLineId, safeOrderId, selectedDate]);

  useEffect(() => {
    if (editingId) return;
    if (latestProductionSlot) {
      setHourSlot(latestProductionSlot);
    }
  }, [safeLineId, safeOrderId, selectedDate, latestProductionSlot, editingId]);

  const totalDefectCount = defectRows.reduce((s, r) => s + Math.max(0, r.count), 0);
  const splitSum = Math.max(0, alterQty) + Math.max(0, rejectQty);
  const splitOverflow = checked > 0 && splitSum > checked;
  const passQty = Math.max(0, checked - splitSum);
  const liveDhu = dhuPct(totalDefectCount, checked);
  const liveAltRej = alterPct(alterQty, checked) + rejectPct(rejectQty, checked);
  const liveRft = rftPct(passQty, checked);
  const validSplit =
    checked > 0 &&
    alterQty >= 0 &&
    rejectQty >= 0 &&
    splitSum <= checked &&
    isAllocatedToLine &&
    !noSewingOutputYet &&
    !allOutputInspected &&
    !exceedsSewingOutput;

  const filteredQc = useMemo(() => {
    return [...data.qc]
      .filter((q) => {
        if (dateScope === 'selected' && q.date !== selectedDate) return false;
        if (filterLineId !== 'ALL' && q.line_id !== filterLineId) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.hour_slot.localeCompare(a.hour_slot);
      });
  }, [data.qc, dateScope, selectedDate, filterLineId]);

  const tableStats = useMemo(() => {
    const tChecked = filteredQc.reduce((s, q) => s + q.checked, 0);
    const tPass = filteredQc.reduce((s, q) => s + q.pass_qty, 0);
    const tDef = filteredQc.reduce(
      (s, q) => s + Object.values(q.defects).reduce((a, b) => a + b, 0),
      0,
    );
    return {
      tChecked,
      tDef,
      avgDhu: dhuPct(tDef, tChecked),
      avgRft: rftPct(tPass, tChecked),
    };
  }, [filteredQc]);

  const topDefects = useMemo(() => {
    const counts = new Map<string, number>();
    filteredQc.forEach((q) => {
      Object.entries(q.defects).forEach(([type, cnt]) => {
        if (cnt > 0) counts.set(type, (counts.get(type) ?? 0) + cnt);
      });
    });
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([type, count]) => ({
        type,
        count,
        sharePct: tableStats.tDef > 0 ? (count / tableStats.tDef) * 100 : 0,
      }));
  }, [filteredQc, tableStats.tDef]);

  const addDefectRow = () => {
    const unused = DEFECT_CATALOG.find((d) => !defectRows.some((r) => r.type === d)) ?? DEFECT_CATALOG[0];
    setDefectRows((prev) => [...prev, { id: `def-${Date.now()}-${prev.length}`, type: unused, count: 1 }]);
  };

  const updateDefectRow = (id: string, patch: Partial<DefectRow>) => {
    setDefectRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeDefectRow = (id: string) => {
    setDefectRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const resetEdit = () => {
    setEditingId(null);
  };

  const handleStartEdit = (q: QcInspection) => {
    setEditingId(q.id);
    setSelectedDate(q.date);
    setLineId(q.line_id);
    setOrderId(q.order_style_id);
    setHourSlot(q.hour_slot);
    setChecked(q.checked);
    setAlterQty(q.alter_qty);
    setRejectQty(q.reject_qty);
    const entries = Object.entries(q.defects);
    setDefectRows(
      entries.length > 0
        ? entries.map(([type, count], idx) => ({ id: `edit-${idx}-${Date.now()}`, type, count }))
        : [{ id: `edit-0-${Date.now()}`, type: DEFECT_CATALOG[0], count: 0 }],
    );
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDeleteRow = (q: QcInspection) => {
    const lineCode = data.lines.find((l) => l.id === q.line_id)?.code ?? q.line_id;
    const styleId = data.orders.find((o) => o.id === q.order_style_id)?.style_id ?? q.order_style_id;
    const ok = window.confirm(
      `Delete QC inspection?\n\nLine ${lineCode} · ${styleId}\n${q.date} · ${q.hour_slot}\nChecked: ${q.checked} pcs`,
    );
    if (!ok) return;
    if (editingId === q.id) resetEdit();
    onDeleteQc(q.id);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !validSplit) return;
    const mergedDefects: Record<string, number> = {};
    for (const row of defectRows) {
      if (row.count > 0 && row.type) {
        mergedDefects[row.type] = (mergedDefects[row.type] ?? 0) + Math.round(row.count);
      }
    }
    const syncId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `qc-sync-${Date.now()}`;
    onAddQc(
      {
        client_sync_id: syncId,
        line_id: safeLineId,
        order_style_id: safeOrderId,
        date: selectedDate,
        hour_slot: hourSlot,
        checked,
        pass_qty: passQty,
        alter_qty: alterQty,
        reject_qty: rejectQty,
        defects: mergedDefects,
      },
      editingId ?? undefined,
    );
    resetEdit();
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Quality Control</div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">QC Inspection Entry</h2>
        <p className="text-xs text-slate-500">
          Date-aware end-line inspection logging with multi-defect counts, RFT/DHU metrics, and full Edit/Delete controls.
        </p>
      </div>

      {/* Date Picker Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-4 w-4 text-teal-700" />
          <span className="text-xs font-bold text-slate-700">Inspection Date:</span>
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
          Logging for <strong className="text-slate-800">{selectedDate}</strong>
        </div>
      </div>

      {/* Pastel QC Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <PastelKpiCard
          title="Garments Checked"
          value={tableStats.tChecked > 0 ? `${fmtInt(tableStats.tChecked)} pcs` : 'No data'}
          subtitle={`${filteredQc.length} inspection log(s)`}
          icon={<CheckCircle2 className="h-5 w-5" />}
          tone="teal"
        />
        <PastelKpiCard
          title="Average RFT %"
          value={tableStats.tChecked > 0 ? fmtPct(tableStats.avgRft) : 'No data'}
          badge={
            tableStats.tChecked === 0
              ? { label: 'No data', tone: 'neutral' }
              : {
                  label: tableStats.avgRft >= 92 ? '● On Target' : '▲ Review',
                  tone: tableStats.avgRft >= 92 ? 'success' : 'warning',
                }
          }
          icon={<ShieldCheck className="h-5 w-5" />}
          tone="emerald"
        />
        <PastelKpiCard
          title="Average DHU %"
          value={tableStats.tChecked > 0 ? fmtPct(tableStats.avgDhu, 2) : 'No data'}
          badge={
            tableStats.tChecked === 0
              ? { label: 'No data', tone: 'neutral' }
              : {
                  label: tableStats.avgDhu <= 5 ? '● Good' : '▲ High DHU',
                  tone: tableStats.avgDhu <= 5 ? 'success' : 'danger',
                }
          }
          icon={<AlertCircle className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-5">
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              {editingEntry ? 'Edit QC Inspection' : 'QC Inspection Form'}
            </h3>
            <div className="flex items-center gap-2">
              {editingEntry && (
                <button
                  type="button"
                  onClick={resetEdit}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" /> Cancel Edit
                </button>
              )}
              <StatusBadge label={canWrite ? 'QC Write Access' : 'Read Only'} tone={canWrite ? 'success' : 'neutral'} />
            </div>
          </div>

          {editingEntry && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
              Editing <strong>Line {data.lines.find((l) => l.id === editingEntry.line_id)?.code}</strong> ·{' '}
              <strong>{editingEntry.date}</strong> · <strong>{editingEntry.hour_slot}</strong> (prev checked:{' '}
              {editingEntry.checked} pcs)
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="font-semibold text-slate-700">Sewing Line</span>
              <select
                value={safeLineId}
                onChange={(e) => setLineId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                {data.lines.map((l) => (
                  <option key={l.id} value={l.id}>
                    Line {l.code}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Allocated Style</span>
              <select
                value={safeOrderId}
                disabled={allocatedOrders.length === 0}
                onChange={(e) => setOrderId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 disabled:bg-slate-50 disabled:text-slate-400"
              >
                {allocatedOrders.length > 0 ? (
                  allocatedOrders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.style_id} ({o.po_no})
                    </option>
                  ))
                ) : (
                  <option value="">No style allocated to Line {selectedLine?.code ?? ''}</option>
                )}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">
                Slot
                {latestProductionSlot && !editingId && (
                  <span className="ml-1.5 text-[10px] font-normal text-teal-700">
                    (latest sewn: {latestProductionSlot === 'FULL_DAY' ? 'Daily' : latestProductionSlot})
                  </span>
                )}
              </span>
              <select
                value={hourSlot}
                onChange={(e) => setHourSlot(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              >
                {QC_SLOTS.map((s) => (
                  <option key={s} value={s}>
                    {s === 'FULL_DAY' ? 'Daily Total (FULL_DAY)' : s}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Total Inspected Pcs</span>
              <input
                type="number"
                min={1}
                value={checked}
                onChange={(e) => setChecked(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-bold"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Alter Pcs</span>
              <input
                type="number"
                min={0}
                value={alterQty}
                onChange={(e) => setAlterQty(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Reject Pcs</span>
              <input
                type="number"
                min={0}
                value={rejectQty}
                onChange={(e) => setRejectQty(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </label>
          </div>

          {/* Multi-defect breakdown rows */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700">
                Defect Breakdown ({totalDefectCount} total points)
              </span>
              {canWrite && (
                <button
                  type="button"
                  onClick={addDefectRow}
                  className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#087F8C] hover:bg-teal-50"
                >
                  <Plus className="h-3 w-3" /> Add Defect
                </button>
              )}
            </div>
            <div className="space-y-2">
              {defectRows.map((row) => (
                <div key={row.id} className="flex items-center gap-2">
                  <select
                    value={row.type}
                    onChange={(e) => updateDefectRow(row.id, { type: e.target.value })}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5"
                  >
                    {DEFECT_CATALOG.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={row.count}
                    onChange={(e) => updateDefectRow(row.id, { count: Number(e.target.value) })}
                    className="tnum w-20 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-center font-semibold"
                    title="Defect points"
                  />
                  {canWrite && defectRows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeDefectRow(row.id)}
                      className="rounded-lg border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50"
                      aria-label="Remove defect row"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {!isAllocatedToLine && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Entry Blocked:</strong> No style is allocated to Line {selectedLine?.code ?? ''} in Line Loading Gantt. QC inspections can only be logged for an allocated style.
              </span>
            </div>
          )}

          {isAllocatedToLine && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-[11px] text-slate-700">
              <span>
                Line Sewing Output: <strong className="tnum text-slate-900">{fmtInt(lineSewingOutput)} pcs</strong>
                {' · '}Already Checked: <strong className="tnum text-slate-900">{fmtInt(alreadyCheckedExclSelf)} pcs</strong>
              </span>
              <span className={availableToInspect > 0 ? 'font-bold text-teal-700' : 'font-bold text-red-700'}>
                Available to Inspect: <span className="tnum">{fmtInt(availableToInspect)} pcs</span>
              </span>
            </div>
          )}

          {noSewingOutputYet && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Entry Blocked:</strong> Sewing output on Line {selectedLine?.code ?? ''} is 0 pcs. Log sewing production in Floor Operations before recording QC inspections.
              </span>
            </div>
          )}

          {allOutputInspected && (
            <div className="flex items-start gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
              <span>
                <strong>All {fmtInt(lineSewingOutput)} sewn pcs inspected.</strong> Log more sewing output in Floor Operations, or click <strong>Edit</strong> on a row below to update an entry.
              </span>
            </div>
          )}

          {exceedsSewingOutput && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Entry Blocked:</strong> Inspected qty ({fmtInt(checked)} pcs) exceeds remaining uninspected sewing output ({fmtInt(availableToInspect)} pcs).
              </span>
            </div>
          )}

          {splitOverflow && !allOutputInspected && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                Alter ({alterQty}) + Reject ({rejectQty}) = {splitSum} pcs exceeds Total Inspected ({checked} pcs).
              </span>
            </div>
          )}

          {checked <= 0 && !allOutputInspected && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Total Inspected quantity must be greater than 0.</span>
            </div>
          )}

          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
            <span className="flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="h-4 w-4" /> Passed without Rework (Auto)
            </span>
            <span className="tnum text-sm font-extrabold">{passQty} pcs</span>
          </div>

          {canWrite && (
            <button
              type="submit"
              disabled={!validSplit}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#087F8C] text-xs font-bold text-white hover:bg-[#06636D] disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {editingEntry
                ? `Update QC Inspection (${selectedDate})`
                : allOutputInspected
                  ? 'All Sewn Output Inspected'
                  : `Save QC Inspection (${selectedDate})`}
            </button>
          )}
        </form>

        {/* Formula & Live KPI Preview */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <h3 className="text-sm font-bold text-slate-900">QC KPI Definitions &amp; Preview</h3>
          <div className="space-y-2 font-mono text-[11px] text-slate-700">
            <div className="rounded-lg border-l-4 border-amber-500 bg-slate-50 p-2.5">
              DHU (%) = Total Defects ÷ Checked × 100
            </div>
            <div className="rounded-lg border-l-4 border-amber-500 bg-slate-50 p-2.5">
              Alter/Reject (%) = (Alter + Reject) ÷ Checked × 100
            </div>
            <div className="rounded-lg border-l-4 border-emerald-500 bg-slate-50 p-2.5">
              RFT (%) = Pass without Rework ÷ Checked × 100
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 pt-2">
            <div className="rounded-xl border border-slate-200 p-3 text-center">
              <div className="text-[10px] font-bold uppercase text-slate-400">Live DHU</div>
              <div
                className={`tnum mt-1 text-lg font-extrabold ${
                  checked <= 0 ? 'text-slate-400' : liveDhu > 8 ? 'text-red-600' : 'text-emerald-700'
                }`}
              >
                {checked > 0 ? fmtPct(liveDhu, 2) : 'No data'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 text-center">
              <div className="text-[10px] font-bold uppercase text-slate-400">Alt + Rej</div>
              <div className={`tnum mt-1 text-lg font-extrabold ${checked <= 0 ? 'text-slate-400' : 'text-amber-700'}`}>
                {checked > 0 ? fmtPct(liveAltRej, 2) : 'No data'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 text-center">
              <div className="text-[10px] font-bold uppercase text-slate-400">Live RFT</div>
              <div className={`tnum mt-1 text-lg font-extrabold ${checked <= 0 ? 'text-slate-400' : 'text-teal-700'}`}>
                {checked > 0 ? fmtPct(liveRft, 2) : 'No data'}
              </div>
            </div>
          </div>

          {/* Top Defects Pareto Mini-Card */}
          <div className="border-t border-slate-100 pt-3">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-800">Top Defects (Filtered)</h4>
              <span className="tnum text-[10px] font-semibold text-slate-500">
                {fmtInt(tableStats.tDef)} total pts
              </span>
            </div>
            {topDefects.length > 0 ? (
              <div className="space-y-2">
                {topDefects.map((d) => (
                  <div key={d.type} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-slate-700">{d.type}</span>
                      <span className="tnum font-bold text-slate-900">
                        {fmtInt(d.count)} ({fmtPct(d.sharePct, 0)})
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{ width: `${Math.min(100, Math.max(4, d.sharePct))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-4 text-center text-[11px] text-slate-400">
                No defects logged for this filter yet.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Filtered QC Log */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">QC Inspections ({filteredQc.length})</h3>
            <p className="text-[11px] text-slate-500">
              Checked: <strong className="tnum text-slate-800">{tableStats.tChecked > 0 ? `${fmtInt(tableStats.tChecked)} pcs` : 'No data'}</strong>
              {' · '}Avg DHU: <strong className="tnum text-amber-700">{tableStats.tChecked > 0 ? fmtPct(tableStats.avgDhu, 2) : 'No data'}</strong>
              {' · '}Avg RFT: <strong className="tnum text-emerald-700">{tableStats.tChecked > 0 ? fmtPct(tableStats.avgRft, 1) : 'No data'}</strong>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={dateScope}
              onChange={(e) => setDateScope(e.target.value as 'selected' | 'all')}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
            >
              <option value="selected">Selected Date ({selectedDate})</option>
              <option value="all">All Dates</option>
            </select>
            <select
              value={filterLineId}
              onChange={(e) => setFilterLineId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
            >
              <option value="ALL">All Lines</option>
              {data.lines.map((l) => (
                <option key={l.id} value={l.id}>
                  Line {l.code}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Line</th>
                <th className="px-4 py-3">Style</th>
                <th className="px-4 py-3">Slot</th>
                <th className="px-4 py-3">Checked</th>
                <th className="px-4 py-3">Pass / Alter / Reject</th>
                <th className="px-4 py-3">Defects</th>
                <th className="px-4 py-3">DHU %</th>
                <th className="px-4 py-3">RFT %</th>
                {canWrite && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredQc.map((q) => {
                const line = data.lines.find((l) => l.id === q.line_id);
                const ord = data.orders.find((o) => o.id === q.order_style_id);
                const totalDef = Object.values(q.defects).reduce((a, b) => a + b, 0);
                const dhu = dhuPct(totalDef, q.checked);
                return (
                  <tr key={q.id} className={editingId === q.id ? 'bg-blue-50' : 'hover:bg-slate-50'}>
                    <td className="tnum px-4 py-3 text-slate-600">{q.date}</td>
                    <td className="px-4 py-3 font-bold text-slate-900">Line {line?.code}</td>
                    <td className="px-4 py-3 font-semibold text-teal-700">{ord?.style_id}</td>
                    <td className="tnum px-4 py-3">
                      {q.hour_slot === 'FULL_DAY' ? <StatusBadge label="Daily Total" tone="info" /> : q.hour_slot}
                    </td>
                    <td className="tnum px-4 py-3 font-bold">{q.checked}</td>
                    <td className="tnum px-4 py-3">
                      {q.pass_qty} / {q.alter_qty} / {q.reject_qty}
                    </td>
                    <td className="tnum px-4 py-3">{totalDef}</td>
                    <td className="tnum px-4 py-3">
                      <StatusBadge label={fmtPct(dhu, 2)} tone={dhu > 8 ? 'danger' : 'success'} />
                    </td>
                    <td className="tnum px-4 py-3 font-bold text-emerald-700">
                      {fmtPct(rftPct(q.pass_qty, q.checked))}
                    </td>
                    {canWrite && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(q)}
                          className="mr-1 inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                          title="Edit QC entry"
                          aria-label="Edit QC entry"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(q)}
                          className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-700"
                          title="Delete QC entry"
                          aria-label="Delete QC entry"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
              {filteredQc.length === 0 && (
                <tr>
                  <td colSpan={canWrite ? 10 : 9} className="px-4 py-8 text-center text-slate-400">
                    No QC inspections match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
