import React, { useState } from 'react';
import { CheckCircle2, Save } from 'lucide-react';
import type { ErpDataset, QcInspection, UserRole } from '../types/erp';
import { alterPct, dhuPct, fmtPct, rejectPct, rftPct } from '../lib/ieFormulas';
import { DEFECT_CATALOG, TODAY_ISO } from '../data/seedData';
import { StatusBadge } from '../components/StatusBadge';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddQc: (entry: Omit<QcInspection, 'id' | 'version'>) => void;
}

export const QualityPage: React.FC<Props> = ({ data, role, onAddQc }) => {
  const canWrite = role === 'admin' || role === 'qc';
  const [lineId, setLineId] = useState(data.lines[0]?.id ?? '');
  const [orderId, setOrderId] = useState(data.orders[0]?.id ?? '');
  const [hourSlot, setHourSlot] = useState('14:00-15:00');
  const [checked, setChecked] = useState(200);
  const [alterQty, setAlterQty] = useState(8);
  const [rejectQty, setRejectQty] = useState(2);
  const [defectType, setDefectType] = useState(DEFECT_CATALOG[0]);
  const [defectCount, setDefectCount] = useState(12);

  const passQty = Math.max(0, checked - alterQty - rejectQty);
  const liveDhu = dhuPct(defectCount, checked);
  const liveAltRej = alterPct(alterQty, checked) + rejectPct(rejectQty, checked);
  const liveRft = rftPct(passQty, checked);
  const validSplit = passQty + alterQty + rejectQty === checked && checked > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !validSplit) return;
    const syncId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `qc-sync-${Date.now()}`;
    onAddQc({
      client_sync_id: syncId,
      line_id: lineId,
      order_style_id: orderId,
      date: TODAY_ISO,
      hour_slot: hourSlot,
      checked,
      pass_qty: passQty,
      alter_qty: alterQty,
      reject_qty: rejectQty,
      defects: defectCount > 0 ? { [defectType]: defectCount } : {},
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Quality Control</div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">QC Inspection Entry</h2>
        <p className="text-xs text-slate-500">
          Capture end-line inspected garments, defect counts, alter/reject pieces, and Right-First-Time (RFT) metrics.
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
              <select value={lineId} onChange={(e) => setLineId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                {data.lines.map((l) => <option key={l.id} value={l.id}>Line {l.code}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Style</span>
              <select value={orderId} onChange={(e) => setOrderId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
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
            <label className="block">
              <span className="font-semibold text-slate-700">Primary Defect Type</span>
              <select value={defectType} onChange={(e) => setDefectType(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                {DEFECT_CATALOG.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Total Defect Points</span>
              <input type="number" min={0} value={defectCount} onChange={(e) => setDefectCount(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
          </div>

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
