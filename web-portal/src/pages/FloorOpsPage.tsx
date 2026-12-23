import React, { useMemo, useState } from 'react';
import { AlertTriangle, CloudOff, RefreshCw, Save, Wifi } from 'lucide-react';
import type { ErpDataset, HourlyProduction, UserRole } from '../types/erp';
import {
  directManpower,
  earnedMinutes,
  fmtPct,
  grossAvailableMinutes,
  grossEfficiencyPct,
  netAvailableMinutes,
  netEfficiencyPct,
} from '../lib/ieFormulas';
import { NPT_REASON_CATALOG, TODAY_ISO } from '../data/seedData';
import { StatusBadge } from '../components/StatusBadge';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddProduction: (entry: Omit<HourlyProduction, 'id' | 'version'>) => void;
  onSyncPending: () => void;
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

export const FloorOpsPage: React.FC<Props> = ({ data, role, onAddProduction, onSyncPending }) => {
  const canWrite = role === 'admin' || role === 'supervisor';
  const [offlineMode, setOfflineMode] = useState(false);
  const [lineId, setLineId] = useState(data.lines[0]?.id ?? '');
  const [orderId, setOrderId] = useState(data.orders[0]?.id ?? '');
  const [hourSlot, setHourSlot] = useState('15:00-16:00');
  const [goodQty, setGoodQty] = useState(82);
  const [operators, setOperators] = useState(data.lines[0]?.std_operators ?? 30);
  const [helpers, setHelpers] = useState(data.lines[0]?.std_helpers ?? 5);
  const [nptMin, setNptMin] = useState(0);
  const [nptReason, setNptReason] = useState(NPT_REASON_CATALOG[0]);
  const [remarks, setRemarks] = useState('');

  const assignedOrderIds = useMemo(
    () => new Set(data.plans.filter((p) => p.line_id === lineId).map((p) => p.order_style_id)),
    [data.plans, lineId],
  );
  const assignedOrders = useMemo(
    () => data.orders.filter((o) => assignedOrderIds.has(o.id)),
    [data.orders, assignedOrderIds],
  );
  const otherOrders = useMemo(
    () => data.orders.filter((o) => !assignedOrderIds.has(o.id)),
    [data.orders, assignedOrderIds],
  );

  const selectedLine = data.lines.find((l) => l.id === lineId);
  const selectedOrder = data.orders.find((o) => o.id === orderId);
  const selectedStd = data.standards.find((s) => s.order_style_id === orderId);
  const isAssignedToLine = assignedOrderIds.has(orderId);
  const isDraftSmv = selectedStd?.status !== 'APPROVED';

  const existingSlot = useMemo(
    () =>
      data.production.find(
        (p) =>
          p.line_id === lineId &&
          p.order_style_id === orderId &&
          p.date === TODAY_ISO &&
          p.hour_slot === hourSlot,
      ),
    [data.production, lineId, orderId, hourSlot],
  );

  const priorGoodQty = useMemo(
    () =>
      data.production
        .filter((p) => p.order_style_id === orderId && p.id !== existingSlot?.id)
        .reduce((sum, p) => sum + p.good_qty, 0),
    [data.production, orderId, existingSlot],
  );
  const projectedStatus =
    selectedOrder && goodQty > 0
      ? priorGoodQty + goodQty >= selectedOrder.qty
        ? 'Completed'
        : 'Running'
      : selectedOrder?.status ?? 'Open';

  const smv = selectedStd?.smv ?? 18;
  const m = directManpower(operators, helpers);
  const gross = grossAvailableMinutes(m, 1);
  const nptExceedsGross = nptMin > gross;
  const net = netAvailableMinutes(gross, nptMin);
  const earned = earnedMinutes(goodQty, smv);
  const gEff = grossEfficiencyPct(earned, gross);
  const nEff = netEfficiencyPct(earned, net);

  const pendingCount = data.production.filter((p) => p.sync_status === 'PENDING').length;

  const handleLineChange = (newLineId: string) => {
    setLineId(newLineId);
    const l = data.lines.find((x) => x.id === newLineId);
    if (l) {
      setOperators(l.std_operators);
      setHelpers(l.std_helpers);
    }
    const linePlanOrder = data.plans.find((p) => p.line_id === newLineId)?.order_style_id;
    if (linePlanOrder) {
      setOrderId(linePlanOrder);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || nptExceedsGross) return;
    const syncId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `sync-${Date.now()}`;
    onAddProduction({
      client_sync_id: syncId,
      line_id: lineId,
      order_style_id: orderId,
      date: TODAY_ISO,
      hour_slot: hourSlot,
      good_qty: Math.max(0, goodQty),
      operators: Math.max(0, operators),
      helpers: Math.max(0, helpers),
      npt_min: Math.max(0, nptMin),
      npt_reason_name: nptMin > 0 ? nptReason : null,
      remarks: remarks.trim(),
      sync_status: offlineMode ? 'PENDING' : 'SYNCED',
    });
    setRemarks('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
            Floor Operations (Offline-First)
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Hourly Production Entry</h2>
          <p className="text-xs text-slate-500">
            Supervisor line entry with helper-inclusive manpower (M = operators + helpers), NPT tracking, and idempotent client_sync_id queue.
          </p>
        </div>

        <button
          onClick={() => setOfflineMode((v) => !v)}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 text-xs font-bold transition ${
            offlineMode
              ? 'border-amber-300 bg-amber-50 text-amber-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {offlineMode ? <CloudOff className="h-4 w-4" /> : <Wifi className="h-4 w-4" />}
          {offlineMode ? 'Offline Queue Mode' : 'Online Auto-Sync'}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        {/* Entry Form */}
        <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Log Hourly Output</h3>
            <StatusBadge label={canWrite ? 'Write Enabled' : 'Read Only'} tone={canWrite ? 'success' : 'neutral'} />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="font-semibold text-slate-700">Sewing Line</span>
              <select value={lineId} onChange={(e) => handleLineChange(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                {data.lines.map((l) => (
                  <option key={l.id} value={l.id}>Line {l.code} (Std {l.std_operators}+{l.std_helpers}M)</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Style / PO</span>
              <select value={orderId} onChange={(e) => setOrderId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                {assignedOrders.length > 0 && (
                  <optgroup label={`Assigned to Line ${selectedLine?.code ?? ''}`}>
                    {assignedOrders.map((o) => (
                      <option key={o.id} value={o.id}>{o.style_id} ({o.po_no}) · {o.status}</option>
                    ))}
                  </optgroup>
                )}
                {otherOrders.length > 0 && (
                  <optgroup label="Other / Unassigned Styles">
                    {otherOrders.map((o) => (
                      <option key={o.id} value={o.id}>{o.style_id} ({o.po_no}) · {o.status}</option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Hour Slot</span>
              <select value={hourSlot} onChange={(e) => setHourSlot(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                {SLOTS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Good Output (pcs)</span>
              <input type="number" min={0} value={goodQty} onChange={(e) => setGoodQty(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-bold" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Actual Operators</span>
              <input type="number" min={0} value={operators} onChange={(e) => setOperators(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">Actual Helpers</span>
              <input type="number" min={0} value={helpers} onChange={(e) => setHelpers(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">NPT (Man-Minutes)</span>
              <input type="number" min={0} value={nptMin} onChange={(e) => setNptMin(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">NPT Reason</span>
              <select disabled={nptMin <= 0} value={nptReason} onChange={(e) => setNptReason(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 disabled:bg-slate-50">
                {NPT_REASON_CATALOG.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label className="col-span-2 block">
              <span className="font-semibold text-slate-700">Remarks</span>
              <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional line supervisor note..." className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
          </div>

          {(!isAssignedToLine || isDraftSmv) && selectedOrder && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Notice:</strong>{' '}
                {isDraftSmv && !isAssignedToLine
                  ? `${selectedOrder.style_id} has a DRAFT SMV and is not assigned to Line ${selectedLine?.code ?? ''}.`
                  : isDraftSmv
                    ? `${selectedOrder.style_id} SMV is still DRAFT — efficiency preview uses estimated SMV.`
                    : `${selectedOrder.style_id} is not loaded on Line ${selectedLine?.code ?? ''} in Line Loading Gantt.`}
              </span>
            </div>
          )}

          {nptExceedsGross && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-[11px] font-semibold text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                NPT ({nptMin} man-min) exceeds this hour&apos;s Gross Available Time ({gross} man-min = {m}M × 60). Please reduce NPT or check manpower.
              </span>
            </div>
          )}

          {existingSlot && !nptExceedsGross && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-[11px] text-blue-900">
              <strong>Slot Already Logged:</strong> Saving will <strong>update</strong> the existing {hourSlot} entry (previous good qty: {existingSlot.good_qty} pcs, NPT: {existingSlot.npt_min}m) instead of creating a duplicate.
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center text-xs">
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Total M</div>
              <div className="tnum font-extrabold text-slate-900">{m} ({operators}+{helpers})</div>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Gross Eff.</div>
              <div className="tnum font-extrabold text-slate-700">{fmtPct(gEff)}</div>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Net Eff.</div>
              <div className="tnum font-extrabold text-emerald-700">{fmtPct(nEff)}</div>
            </div>
          </div>

          {selectedOrder && goodQty > 0 && (
            <div className="text-center text-[11px] text-slate-500">
              Saving will auto-set <strong className="text-slate-800">{selectedOrder.style_id}</strong> status →{' '}
              <strong className="text-emerald-700">{projectedStatus}</strong> ({priorGoodQty + goodQty} / {selectedOrder.qty} pcs)
            </div>
          )}

          {canWrite && (
            <button
              type="submit"
              disabled={nptExceedsGross}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#087F8C] text-xs font-bold text-white hover:bg-[#06636D] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {existingSlot
                ? `Update Existing ${hourSlot} Entry`
                : offlineMode
                  ? 'Save to Local Pending Queue'
                  : 'Save & Sync Hourly Entry'}
            </button>
          )}
        </form>

        {/* Sync Status Panel */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <h3 className="text-sm font-bold text-slate-900">Sync Queue &amp; Deduplication</h3>
          <p className="text-xs text-slate-500">
            Mirrors the Android WorkManager + PostgreSQL <code className="font-mono text-[11px]">upsert_offline_production_log</code> RPC.
          </p>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5">
              <span className="text-slate-600">Connection State</span>
              <StatusBadge label={offlineMode ? 'Offline Simulated' : 'Online'} tone={offlineMode ? 'warning' : 'success'} />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5">
              <span className="text-slate-600">Pending Local Entries</span>
              <span className="tnum font-extrabold text-slate-900">{pendingCount}</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5">
              <span className="text-slate-600">Synced Today</span>
              <span className="tnum font-extrabold text-emerald-700">
                {data.production.filter((p) => p.date === TODAY_ISO && p.sync_status !== 'PENDING').length}
              </span>
            </div>
          </div>

          {pendingCount > 0 && (
            <button
              onClick={onSyncPending}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#162238] text-xs font-bold text-white hover:bg-slate-800"
            >
              <RefreshCw className="h-4 w-4" /> Sync {pendingCount} Pending Entries
            </button>
          )}
        </div>
      </div>

      {/* Recent Entries */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">Recent Hourly Floor Entries ({data.production.length})</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Line</th>
              <th className="px-4 py-3">Style</th>
              <th className="px-4 py-3">Hour</th>
              <th className="px-4 py-3">Good Qty</th>
              <th className="px-4 py-3">Manpower (M)</th>
              <th className="px-4 py-3">NPT</th>
              <th className="px-4 py-3">Sync</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[...data.production].reverse().slice(0, 12).map((p) => {
              const line = data.lines.find((l) => l.id === p.line_id);
              const ord = data.orders.find((o) => o.id === p.order_style_id);
              return (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-bold text-slate-900">Line {line?.code}</td>
                  <td className="px-4 py-2.5 font-semibold text-teal-700">{ord?.style_id}</td>
                  <td className="tnum px-4 py-2.5">{p.hour_slot}</td>
                  <td className="tnum px-4 py-2.5 font-bold">{p.good_qty}</td>
                  <td className="tnum px-4 py-2.5">{p.operators}+{p.helpers} = {directManpower(p.operators, p.helpers)}</td>
                  <td className="tnum px-4 py-2.5">{p.npt_min > 0 ? `${p.npt_min}m (${p.npt_reason_name ?? ''})` : '—'}</td>
                  <td className="px-4 py-2.5">
                    <StatusBadge label={p.sync_status === 'PENDING' ? 'Pending' : 'Synced'} tone={p.sync_status === 'PENDING' ? 'warning' : 'success'} />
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
