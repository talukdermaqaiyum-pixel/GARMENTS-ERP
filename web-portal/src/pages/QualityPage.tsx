import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Plus, Save, Trash2 } from 'lucide-react';
import type { ErpDataset, QcInspection, UserRole } from '../types/erp';
import { alterPct, dhuPct, fmtPct, rejectPct, rftPct } from '../lib/ieFormulas';
import { DEFECT_CATALOG, TODAY_ISO } from '../data/seedData';
import { StatusBadge } from '../components/StatusBadge';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddQc: (entry: Omit<QcInspection, 'id' | 'version'>) => void;
}

interface DefectRow {
  id: string;
  type: string;
  count: number;
}

export const QualityPage: React.FC<Props> = ({ data, role, onAddQc }) => {
  const canWrite = role === 'admin' || role === 'qc';
  const [lineId, setLineId] = useState(data.lines[0]?.id ?? '');
  const [orderId, setOrderId] = useState(data.orders[0]?.id ?? '');
  const [hourSlot, setHourSlot] = useState('14:00-15:00');
  const [checked, setChecked] = useState(200);
  const [alterQty, setAlterQty] = useState(8);
  const [rejectQty, setRejectQty] = useState(2);
  const [defectRows, setDefectRows] = useState<DefectRow[]>([
    { id: 'def-1', type: DEFECT_CATALOG[0], count: 12 },
  ]);

  const safeLineId = data.lines.some((l) => l.id === lineId) ? lineId : (data.lines[0]?.id ?? '');
  const safeOrderId = data.orders.some((o) => o.id === orderId) ? orderId : (data.orders[0]?.id ?? '');

  const totalDefectCount = defectRows.reduce((s, r) => s + Math.max(0, r.count), 0);
  const splitSum = Math.max(0, alterQty) + Math.max(0, rejectQty);
  const splitOverflow = checked > 0 && splitSum > checked;
  const passQty = Math.max(0, checked - splitSum);
  const liveDhu = dhuPct(totalDefectCount, checked);
  const liveAltRej = alterPct(alterQty, checked) + rejectPct(rejectQty, checked);
  const liveRft = rftPct(passQty, checked);
  const validSplit = checked > 0 && alterQty >= 0 && rejectQty >= 0 && splitSum <= checked;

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !validSplit) return;
    const mergedDefects: Record<string, number> = {};
    for (const row of defectRows) {
      if (row.count > 0 && row.type) {
        mergedDefects[row.type] = (mergedDefects[row.type] ?? 0) + Math.round(row.count);
      }
    }
    const syncId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `qc-sync-${Date.now()}`;
    onAddQc({
      client_sync_id: syncId,
      line_id: safeLineId,
      order_style_id: safeOrderId,
      date: TODAY_ISO,
      hour_slot: hourSlot,
      checked,
      pass_qty: passQty,
      alter_qty: alterQty,
      reject_qty: rejectQty,
      defects: mergedDefects,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Quality Control</div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">QC Inspection Entry</h2>
        <p className="text-xs text-slate-500">
          Capture end-line inspected garments, multi-defect counts, alter/reject pieces, and Right-First-Time (RFT) metrics.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">QC Inspection Form</h3>
            <StatusBadge label={canWrite ? 'QC Write Access' : 'Read Only'} tone={canWrite ? 'success' : 'neutral'} />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="font-semibold text-slate-700">Sewing Line</span>
              <select value={safeLineId} onChange={(e) => setLineId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                {data.lines.map((l) => <option key={l.id} value={l.id}>Line {l.code}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Style</span>
              <select value={safeOrderId} onChange={(e) => setOrderId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                {data.orders.map((o) => <option key={o.id} value={o.id}>{o.style_id} ({o.po_no})</option>)}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Hour Slot</span>
              <input value={hourSlot} onChange={(e) => setHourSlot(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Total Inspected Pcs</span>
              <input type="number" min={1} value={checked} onChange={(e) => setChecked(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-bold" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Alter Pcs</span>
              <input type="number" min={0} value={alterQty} onChange={(e) => setAlterQty(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Reject Pcs</span>
              <input type="number" min={0} value={rejectQty} onChange={(e) => setRejectQty(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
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
                    {DEFECT_CATALOG.map((d) => <option key={d} value={d}>{d}</option>)}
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

          {splitOverflow && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                Alter ({alterQty}) + Reject ({rejectQty}) = {splitSum} pcs exceeds Total Inspected ({checked} pcs). Reduce Alter/Reject or increase Checked to save.
              </span>
            </div>
          )}

          {checked <= 0 && (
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
              <Save className="h-4 w-4" /> Save QC Inspection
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
              <div className={`tnum mt-1 text-lg font-extrabold ${liveDhu > 8 ? 'text-red-600' : 'text-emerald-700'}`}>
                {fmtPct(liveDhu, 2)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 text-center">
              <div className="text-[10px] font-bold uppercase text-slate-400">Alt + Rej</div>
              <div className="tnum mt-1 text-lg font-extrabold text-amber-700">{fmtPct(liveAltRej, 2)}</div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3 text-center">
              <div className="text-[10px] font-bold uppercase text-slate-400">Live RFT</div>
              <div className="tnum mt-1 text-lg font-extrabold text-teal-700">{fmtPct(liveRft, 2)}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Recent QC Log */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">Recent QC Inspections ({data.qc.length})</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Line</th>
              <th className="px-4 py-3">Style</th>
              <th className="px-4 py-3">Slot</th>
              <th className="px-4 py-3">Checked</th>
              <th className="px-4 py-3">Pass / Alter / Reject</th>
              <th className="px-4 py-3">Defects</th>
              <th className="px-4 py-3">DHU %</th>
              <th className="px-4 py-3">RFT %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[...data.qc].reverse().map((q) => {
              const line = data.lines.find((l) => l.id === q.line_id);
              const ord = data.orders.find((o) => o.id === q.order_style_id);
              const totalDef = Object.values(q.defects).reduce((a, b) => a + b, 0);
              const dhu = dhuPct(totalDef, q.checked);
              return (
                <tr key={q.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-bold text-slate-900">Line {line?.code}</td>
                  <td className="px-4 py-3 font-semibold text-teal-700">{ord?.style_id}</td>
                  <td className="tnum px-4 py-3">{q.hour_slot}</td>
                  <td className="tnum px-4 py-3 font-bold">{q.checked}</td>
                  <td className="tnum px-4 py-3">{q.pass_qty} / {q.alter_qty} / {q.reject_qty}</td>
                  <td className="tnum px-4 py-3">{totalDef}</td>
                  <td className="tnum px-4 py-3">
                    <StatusBadge label={fmtPct(dhu, 2)} tone={dhu > 8 ? 'danger' : 'success'} />
                  </td>
                  <td className="tnum px-4 py-3 font-bold text-emerald-700">{fmtPct(rftPct(q.pass_qty, q.checked))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
