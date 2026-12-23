import React, { useMemo, useState } from 'react';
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
import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import type { ErpDataset, ObOperation, UserRole } from '../types/erp';
import {
  bottleneckCycleTime,
  balanceLossPct,
  fmtNum,
  fmtPct,
  lineBalancingEfficiency,
  operationCycleTime,
  pitchTime,
} from '../lib/ieFormulas';
import { StatusBadge } from '../components/StatusBadge';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddOp: (standardId: string, op: Omit<ObOperation, 'id' | 'standard_id' | 'seq'>) => void;
  onDeleteOp: (standardId: string, opId: string) => void;
  onApproveStd: (standardId: string) => void;
}

/** IE Standards & Operation Breakdown (strictly NO stopwatch / time study screen). */
export const IeStandardsPage: React.FC<Props> = ({ data, role, onAddOp, onDeleteOp, onApproveStd }) => {
  const canEdit = role === 'admin' || role === 'ie';
  const [selectedOrderId, setSelectedOrderId] = useState(data.orders[0]?.id ?? '');
  const [opName, setOpName] = useState('');
  const [machine, setMachine] = useState('SNLS');
  const [smv, setSmv] = useState('1.25');
  const [workers, setWorkers] = useState('2');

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
  const bct = ops.length ? bottleneckCycleTime(ops) : 0;
  const pitch = totalWorkers > 0 ? pitchTime(totalSmv, totalWorkers) : 0;
  const lbe = bct > 0 && totalWorkers > 0 ? lineBalancingEfficiency(totalSmv, totalWorkers, bct) : 0;

  const pitchChart = ops.map((o) => {
    const ct = operationCycleTime(o.smv, o.workers);
    return { name: `#${o.seq}`, op: o.name, ct: Number(ct.toFixed(3)), isBottleneck: Math.abs(ct - bct) < 1e-4 };
  });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStd || !opName.trim()) return;
    onAddOp(selectedStd.id, {
      name: opName.trim(),
      machine: machine.trim() || 'SNLS',
      smv: Math.max(0.05, Number(smv) || 0.5),
      workers: Math.max(1, Number(workers) || 1),
    });
    setOpName('');
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Industrial Engineering</div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">IE Standards &amp; Operation Breakdown</h2>
        <p className="text-xs text-slate-500">
          Total SMV = sum of OB operations. Editing operations resets status to DRAFT until IE re-approves. No stopwatch module.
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
          <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <StatBox label="Total SMV" value={`${fmtNum(totalSmv)} min`} />
            <StatBox label="Direct Manpower (M)" value={`${totalWorkers || 35}`} />
            <StatBox label="Pitch Time" value={`${fmtNum(pitch, 3)} m`} />
            <StatBox label="Bottleneck (BCT)" value={`${fmtNum(bct, 3)} m`} />
            <StatBox label="Line Balance (LBE)" value={`${fmtPct(lbe)}`} sub={`Loss ${fmtPct(balanceLossPct(lbe))}`} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs text-slate-600">
              <strong>Learning Curve:</strong> [{selectedStd.learning_curve.join(' / ')}]% ·{' '}
              <strong>Target Eff:</strong> {selectedStd.target_eff}% ·{' '}
              <strong>COT:</strong> {selectedStd.cot_min} min ·{' '}
              <strong>Status:</strong>{' '}
              <StatusBadge label={selectedStd.status} tone={selectedStd.status === 'APPROVED' ? 'success' : 'warning'} />
            </div>
            {canEdit && (
              <button
                onClick={() => onApproveStd(selectedStd.id)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white hover:bg-[#06636D]"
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
                    <Tooltip formatter={(val: number) => [`${val} min`, 'Cycle Time']} />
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
                <p className="text-xs text-slate-500">Includes helper operations (thread trimming, inline checking)</p>
              </div>
              {canEdit && (
                <form onSubmit={handleAdd} className="flex flex-wrap items-center gap-2 text-xs">
                  <input value={opName} onChange={(e) => setOpName(e.target.value)} placeholder="Operation name" className="rounded-lg border border-slate-200 px-3 py-1.5" required />
                  <input value={machine} onChange={(e) => setMachine(e.target.value)} placeholder="Machine" className="w-24 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                  <input type="number" step="0.01" value={smv} onChange={(e) => setSmv(e.target.value)} placeholder="SMV" className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                  <input type="number" min={1} value={workers} onChange={(e) => setWorkers(e.target.value)} placeholder="Wkr" className="w-16 rounded-lg border border-slate-200 px-2.5 py-1.5" />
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
                    <th className="px-4 py-3">Flag</th>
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
                        <td className="px-4 py-3">{isBct ? <StatusBadge label="Bottleneck" tone="danger" /> : <StatusBadge label="Balanced" tone="success" />}</td>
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
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        No operations defined yet. Header SMV is currently {fmtNum(selectedStd.smv)} min.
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
