import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  Cell,
} from 'recharts';
import { AlertOctagon, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import type { ErpDataset, ObOperation, UserRole } from '../types/erp';
import {
  balanceLossPct,
  bottleneckCycleTime,
  fmtNum,
  fmtPct,
  lineBalancingEfficiency,
  lineFeedingTimeMinutes,
  newStylePlanningLadder,
  operationCycleTime,
  peakPlanEffByTier,
  pitchTime,
  repeatStylePlanningLadder,
} from '../lib/ieFormulas';
import { StatusBadge } from '../components/StatusBadge';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddOp: (standardId: string, op: Omit<ObOperation, 'id' | 'standard_id' | 'seq'>) => void;
  onDeleteOp: (standardId: string, opId: string) => void;
  onToggleCriticalOp: (opId: string) => void;
  onApproveStd: (standardId: string) => void;
  preselectedOrderId?: string | null;
  onClearPreselect?: () => void;
}

/** IE Standards & Operation Breakdown (strictly NO stopwatch / time study screen). */
export const IeStandardsPage: React.FC<Props> = ({
  data,
  role,
  onAddOp,
  onDeleteOp,
  onToggleCriticalOp,
  onApproveStd,
  preselectedOrderId,
  onClearPreselect,
}) => {
  const canEdit = role === 'admin' || role === 'ie';
  const [selectedOrderId, setSelectedOrderId] = useState(data.orders[0]?.id ?? '');

  useEffect(() => {
    if (preselectedOrderId && data.orders.some((o) => o.id === preselectedOrderId)) {
      setSelectedOrderId(preselectedOrderId);
      onClearPreselect?.();
      return;
    }
    if (data.orders.length > 0 && !data.orders.some((o) => o.id === selectedOrderId)) {
      setSelectedOrderId(data.orders[0].id);
    }
  }, [preselectedOrderId, data.orders, selectedOrderId, onClearPreselect]);
  const [opName, setOpName] = useState('');
  const [machine, setMachine] = useState('SNLS');
  const [smv, setSmv] = useState('1.25');
  const [workers, setWorkers] = useState('2');
  const [isCritical, setIsCritical] = useState(false);

  const selectedOrder = useMemo(
    () => data.orders.find((o) => o.id === selectedOrderId),
    [data.orders, selectedOrderId],
  );
  const selectedStd = useMemo(
    () => data.standards.find((s) => s.order_style_id === selectedOrderId),
    [data.standards, selectedOrderId],
  );
  const ops = useMemo(
    () => (selectedStd ? data.operations.filter((o) => o.standard_id === selectedStd.id) : []),
    [data.operations, selectedStd],
  );

  const totalWorkers = ops.reduce((s, o) => s + o.workers, 0);
  const totalSmv = ops.length ? ops.reduce((s, o) => s + o.smv, 0) : selectedStd?.smv ?? 0;
  const criticalCount = ops.filter((o) => o.is_critical).length;
  const bct = ops.length ? bottleneckCycleTime(ops) : 0;
  const pitch = totalWorkers > 0 ? pitchTime(totalSmv, totalWorkers) : 0;
  const lbe = bct > 0 && totalWorkers > 0 ? lineBalancingEfficiency(totalSmv, totalWorkers, bct) : 0;

  const autoPeakEff = peakPlanEffByTier(selectedOrder?.complexity, totalSmv);
  const autoNewLadder = newStylePlanningLadder(totalSmv);
  const autoRepeatLadder = repeatStylePlanningLadder(totalSmv);
  const stdFeedingMin = Math.round(lineFeedingTimeMinutes(totalSmv, false));
  const critFeedingMin = Math.round(lineFeedingTimeMinutes(totalSmv, true));

  const pitchChart = ops.map((o) => {
    const ct = operationCycleTime(o.smv, o.workers);
    return {
      name: `#${o.seq}`,
      op: o.name,
      ct: Number(ct.toFixed(3)),
      isBottleneck: Math.abs(ct - bct) < 1e-4,
      isCritical: Boolean(o.is_critical),
    };
  });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStd || !opName.trim()) return;
    onAddOp(selectedStd.id, {
      name: opName.trim(),
      machine: machine.trim() || 'SNLS',
      smv: Math.max(0.05, Number(smv) || 0.5),
      workers: Math.max(1, Number(workers) || 1),
      is_critical: isCritical,
    });
    setOpName('');
    setIsCritical(false);
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Industrial Engineering</div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">IE Standards &amp; Operation Breakdown</h2>
        <p className="text-xs text-slate-500">
          Total SMV = sum of OB operations · Critical Operations flagged for high defect probability · Auto Peak Eff% &amp; Line Feeding Time (SMV×20).
        </p>
      </div>

      {/* Style selector chips */}
      <div className="flex flex-wrap gap-2">
        {data.orders.map((o) => {
          const st = data.standards.find((s) => s.order_style_id === o.id);
          const active = o.id === selectedOrderId;
          return (
            <button
              key={o.id}
              onClick={() => setSelectedOrderId(o.id)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition ${
                active ? 'border-[#087F8C] bg-teal-50 text-teal-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{o.style_id}</span>
              <StatusBadge label={st?.status ?? 'DRAFT'} tone={st?.status === 'APPROVED' ? 'success' : 'warning'} />
            </button>
          );
        })}
      </div>

      {selectedStd && (
        <>
          {/* Summary Bar */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
            <StatBox
              label="Total SMV"
              value={ops.length > 0 ? `${fmtNum(totalSmv)} min` : '0.00 min'}
              sub={
                ops.length > 0
                  ? `Sum of ${ops.length} ops · Peak Eff ${autoPeakEff}%`
                  : `0 ops (Est. ${fmtNum(selectedStd.smv)}m) · Peak Eff ${autoPeakEff}%`
              }
            />
            <StatBox label="Direct M" value={`${totalWorkers}`} sub={`${criticalCount} Critical Op(s)`} />
            <StatBox label="Pitch Time" value={`${fmtNum(pitch, 3)} m`} />
            <StatBox label="Bottleneck (BCT)" value={`${fmtNum(bct, 3)} m`} />
            <StatBox label="Line Balance" value={`${fmtPct(lbe)}`} sub={`Loss ${fmtPct(balanceLossPct(lbe))}`} />
            <StatBox label="Feeding Time" value={`${stdFeedingMin} m`} sub={`Easy→Crit: ${critFeedingMin} m`} />
          </div>

          {/* Standard Ladders & Approval Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="space-y-1 text-xs text-slate-600">
              <div>
                <strong>New Style Ladder:</strong> [{autoNewLadder.join(' / ')}]% ·{' '}
                <strong>Repeat (≤6 wks):</strong> [{autoRepeatLadder.join(' / ')}]% ·{' '}
                <strong>Status:</strong>{' '}
                <StatusBadge label={selectedStd.status} tone={selectedStd.status === 'APPROVED' ? 'success' : 'warning'} />
              </div>
              {ops.length === 0 ? (
                <div className="text-[11px] font-semibold text-amber-700">
                  Add at least one OB operation below to approve SMV. Header SMV is locked to the exact sum of operations.
                </div>
              ) : (
                <div className="text-[11px] text-slate-500">
                  <strong>Critical Operation Definition:</strong> Operations where defect-occurring probability is high (flag below for inline QC &amp; +20% changeover setup tracking).
                </div>
              )}
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={ops.length === 0}
                title={ops.length === 0 ? 'Add OB operations before approving SMV' : undefined}
                onClick={() => onApproveStd(selectedStd.id)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white hover:bg-[#06636D] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
              >
                <CheckCircle2 className="h-4 w-4" />
                {selectedStd.status === 'APPROVED' ? 'Re-Approve SMV' : 'Approve SMV'}
              </button>
            )}
          </div>

          {/* Pitch Diagram */}
          {pitchChart.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900">Operation Pitch Diagram</h3>
              <p className="mb-4 text-xs text-slate-500">
                Red bar = Bottleneck (BCT) · Green dashed line = Pitch Time ({fmtNum(pitch, 3)} min)
              </p>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={pitchChart}>
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val) => [`${val} min`, 'Cycle Time']} />
                    <ReferenceLine y={pitch} stroke="#10B981" strokeDasharray="5 4" strokeWidth={2} />
                    <Bar dataKey="ct" radius={[6, 6, 0, 0]}>
                      {pitchChart.map((entry, idx) => (
                        <Cell key={idx} fill={entry.isBottleneck ? '#DC2626' : entry.ct > pitch ? '#D97706' : '#087F8C'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* OB Table */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Operation Breakdown ({ops.length} operations)</h3>
                <p className="text-xs text-slate-500">Includes helper operations &amp; Critical Operation flags</p>
              </div>
              {canEdit && (
                <form onSubmit={handleAdd} className="flex flex-wrap items-center gap-2 text-xs">
                  <input value={opName} onChange={(e) => setOpName(e.target.value)} placeholder="Operation name" className="rounded-lg border border-slate-200 px-3 py-1.5" required />
                  <input value={machine} onChange={(e) => setMachine(e.target.value)} placeholder="Machine" className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                  <input type="number" step="0.01" value={smv} onChange={(e) => setSmv(e.target.value)} placeholder="SMV" className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                  <input type="number" min={1} value={workers} onChange={(e) => setWorkers(e.target.value)} placeholder="Wkr" className="w-16 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                  <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-red-700">
                    <input type="checkbox" checked={isCritical} onChange={(e) => setIsCritical(e.target.checked)} className="h-3.5 w-3.5 accent-red-600" />
                    Critical
                  </label>
                  <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#087F8C] px-3 py-1.5 font-bold text-white hover:bg-[#06636D]">
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </form>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Seq</th>
                    <th className="px-4 py-3">Operation</th>
                    <th className="px-4 py-3">Machine</th>
                    <th className="px-4 py-3">SMV (min)</th>
                    <th className="px-4 py-3">Workers</th>
                    <th className="px-4 py-3">Cycle Time</th>
                    <th className="px-4 py-3">Quality Risk</th>
                    <th className="px-4 py-3">Balance</th>
                    {canEdit && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ops.map((op) => {
                    const ct = operationCycleTime(op.smv, op.workers);
                    const isBct = Math.abs(ct - bct) < 1e-4;
                    return (
                      <tr key={op.id} className="hover:bg-slate-50">
                        <td className="tnum px-4 py-3 font-mono text-slate-500">#{op.seq}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">{op.name}</td>
                        <td className="px-4 py-3">{op.machine}</td>
                        <td className="tnum px-4 py-3">{fmtNum(op.smv)}</td>
                        <td className="tnum px-4 py-3">{op.workers}</td>
                        <td className="tnum px-4 py-3 font-semibold">{fmtNum(ct, 3)} m</td>
                        <td className="px-4 py-3">
                          <button
                            disabled={!canEdit}
                            onClick={() => onToggleCriticalOp(op.id)}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              op.is_critical
                                ? 'border-red-200 bg-red-50 text-red-700'
                                : 'border-slate-200 bg-slate-50 text-slate-500'
                            } ${canEdit ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                          >
                            {op.is_critical && <AlertOctagon className="h-3 w-3" />}
                            {op.is_critical ? 'Critical Op' : 'Standard'}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          {isBct ? <StatusBadge label="Bottleneck" tone="danger" /> : <StatusBadge label="Balanced" tone="success" />}
                        </td>
                        {canEdit && (
                          <td className="px-4 py-3 text-right">
                            <button onClick={() => onDeleteOp(selectedStd.id, op.id)} className="rounded p-1.5 text-red-600 hover:bg-red-50" aria-label="Delete operation">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {ops.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                        No operations defined yet. Add OB operations to compute header SMV and unlock approval.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

const StatBox: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
    <div className="tnum mt-1 text-lg font-extrabold text-slate-900">{value}</div>
    {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
  </div>
);
