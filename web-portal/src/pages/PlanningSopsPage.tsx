import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CheckCircle2, ClipboardList, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { isAdminRole, type ErpDataset, type GateStatus, type SamplePlanItem, type TaMilestone, type UserRole } from '../types/erp';
import { StatusBadge } from '../components/StatusBadge';
import { TODAY_ISO } from '../data/seedData';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddTa: (item: Omit<TaMilestone, 'id'>) => void;
  onToggleTaStatus: (id: string) => void;
  onDeleteTa: (id: string) => void;
  onCycleRiskGate: (id: string, field: keyof Pick<
    ErpDataset['riskAnalysis'][number],
    | 'pattern_status'
    | 'sample_status'
    | 'fabrics_status'
    | 'accessories_status'
    | 'machines_folders_status'
    | 'special_ops_status'
    | 'emb_print_status'
  >) => void;
  onAddSample: (item: Omit<SamplePlanItem, 'id'>) => void;
  onCycleSampleStatus: (id: string) => void;
  onDeleteSample: (id: string) => void;
}

const GATE_ORDER: GateStatus[] = ['PENDING', 'OK', 'WATCH', 'RISK'];
const calcSampleCapacity = (ops: number, helpers: number) =>
  Math.max(1, Math.round(((Math.max(0, ops) + Math.max(0, helpers)) * 8 * 60 * 0.45) / 25));

export const PlanningSopsPage: React.FC<Props> = ({
  data,
  role,
  onAddTa,
  onToggleTaStatus,
  onDeleteTa,
  onCycleRiskGate,
  onAddSample,
  onCycleSampleStatus,
  onDeleteSample,
}) => {
  const canEdit = isAdminRole(role) || role === 'planner';
  const [tab, setTab] = useState<'ta' | 'risk' | 'sample'>('risk');

  // T&A state
  const [selectedOrderId, setSelectedOrderId] = useState(data.orders[0]?.id ?? '');
  const [activity, setActivity] = useState('');
  const [deps, setDeps] = useState('');
  const [offsetDays, setOffsetDays] = useState(-10);
  const [calDate, setCalDate] = useState(TODAY_ISO);
  const [responsible, setResponsible] = useState('Merchandising');

  // Sample Room Plan state
  const [sampleOps, setSampleOps] = useState(12);
  const [sampleHelpers, setSampleHelpers] = useState(4);
  const [sampleCapacity, setSampleCapacity] = useState(() => calcSampleCapacity(12, 4));
  const [smpBuyer, setSmpBuyer] = useState('H&M Studio');
  const [smpStyle, setSmpStyle] = useState('');
  const [smpItem, setSmpItem] = useState('Pant');
  const [smpType, setSmpType] = useState<SamplePlanItem['sample_type']>('FIT');
  const [smpPlanDate, setSmpPlanDate] = useState(TODAY_ISO);
  const [smpQty, setSmpQty] = useState(6);

  // Guard against currently selected order being deleted
  useEffect(() => {
    if (!data.orders.some((o) => o.id === selectedOrderId)) {
      setSelectedOrderId(data.orders[0]?.id ?? '');
    }
  }, [data.orders, selectedOrderId]);

  const handleSampleOpsChange = (nextOps: number) => {
    const safeOps = Math.max(1, nextOps);
    setSampleOps(safeOps);
    setSampleCapacity(calcSampleCapacity(safeOps, sampleHelpers));
  };

  const handleSampleHelpersChange = (nextHelpers: number) => {
    const safeHelpers = Math.max(0, nextHelpers);
    setSampleHelpers(safeHelpers);
    setSampleCapacity(calcSampleCapacity(sampleOps, safeHelpers));
  };

  const selectedOrder = data.orders.find((o) => o.id === selectedOrderId);
  const orderMilestones = useMemo(
    () => data.taMilestones.filter((m) => m.order_style_id === selectedOrderId).sort((a, b) => a.seq - b.seq),
    [data.taMilestones, selectedOrderId],
  );

  const sampleTotals = useMemo(() => {
    const dev = data.samplePlan.filter((s) => s.sample_type === 'DEVELOPMENT').reduce((sum, s) => sum + s.qty, 0);
    const fit = data.samplePlan.filter((s) => s.sample_type === 'FIT').reduce((sum, s) => sum + s.qty, 0);
    const pp = data.samplePlan.filter((s) => s.sample_type === 'PP').reduce((sum, s) => sum + s.qty, 0);
    const sizeSet = data.samplePlan.filter((s) => s.sample_type === 'SIZE_SET').reduce((sum, s) => sum + s.qty, 0);
    const grand = dev + fit + pp + sizeSet;
    return { dev, fit, pp, sizeSet, grand, variance: sampleCapacity - grand };
  }, [data.samplePlan, sampleCapacity]);

  const handleAddTaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activity.trim() || !selectedOrderId) return;
    onAddTa({
      order_style_id: selectedOrderId,
      seq: orderMilestones.length + 1,
      activity: activity.trim(),
      dependencies: deps.trim() || '—',
      offset_days: offsetDays,
      calendar_date: calDate,
      revised_date: null,
      status: 'PENDING',
      remarks: '',
      responsible: responsible.trim() || 'Planner',
    });
    setActivity('');
    setDeps('');
  };

  const handleAddSampleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!smpStyle.trim()) return;
    onAddSample({
      buyer: smpBuyer.trim() || 'Buyer',
      style_id: smpStyle.trim().toUpperCase(),
      item: smpItem.trim() || 'Garment',
      sample_type: smpType,
      plan_date: smpPlanDate || TODAY_ISO,
      qty: Math.max(1, smpQty),
      status: 'PLANNED',
      remarks: '',
    });
    setSmpStyle('');
  };

  const gatePill = (status: GateStatus) => {
    const map: Record<GateStatus, string> = {
      OK: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      WATCH: 'bg-amber-100 text-amber-800 border-amber-200',
      RISK: 'bg-red-100 text-red-800 border-red-200',
      PENDING: 'bg-slate-100 text-slate-600 border-slate-200',
    };
    return map[status];
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
            Factory Planning SOPs
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Risk Analysis, T&amp;A Calendar &amp; Sample Plan
          </h2>
          <p className="text-xs text-slate-500">
            Digitized Planning Department SOPs: Weekly Risk Meeting (Running / Next 1 / Next 2), Time &amp; Action follow-up, and Sample Room capacity.
          </p>
        </div>

        <div className="inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold shadow-sm">
          <button
            onClick={() => setTab('risk')}
            className={`flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 ${tab === 'risk' ? 'bg-[#087F8C] text-white' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            <ShieldAlert className="h-3.5 w-3.5" /> Weekly Risk Analysis
          </button>
          <button
            onClick={() => setTab('ta')}
            className={`flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 ${tab === 'ta' ? 'bg-[#087F8C] text-white' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            <CalendarCheck className="h-3.5 w-3.5" /> T&amp;A Calendar
          </button>
          <button
            onClick={() => setTab('sample')}
            className={`flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 ${tab === 'sample' ? 'bg-[#087F8C] text-white' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            <ClipboardList className="h-3.5 w-3.5" /> Sample Plan
          </button>
        </div>
      </div>

      {/* TAB 1: WEEKLY PLANNING RISK ANALYSIS MEETING */}
      {tab === 'risk' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <strong>Weekly Risk Meeting Matrix:</strong> Click any readiness badge (Pattern, Sample, Fabrics, Accessories, M/Cs &amp; Folders, Special Oprns, Emb/Print) to cycle status ({GATE_ORDER.join(' → ')}).
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-[11px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="sticky left-0 z-20 bg-slate-50 px-3 py-3 shadow-[1px_0_0_#e2e8f0]">Line / Slot</th>
                  <th className="px-3 py-3">Style</th>
                  <th className="px-3 py-3">BPCD / PCD</th>
                  <th className="px-3 py-3">Sew Start → End</th>
                  <th className="px-3 py-3">Ship Date</th>
                  <th className="px-2 py-3 text-center">Pattern</th>
                  <th className="px-2 py-3 text-center">Sample</th>
                  <th className="px-2 py-3 text-center">Fabrics</th>
                  <th className="px-2 py-3 text-center">Access.</th>
                  <th className="px-2 py-3 text-center">M/C Fldr</th>
                  <th className="px-2 py-3 text-center">Sp. Ops</th>
                  <th className="px-2 py-3 text-center">Emb/Prt</th>
                  <th className="px-3 py-3">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.riskAnalysis.map((rk) => {
                  const line = data.lines.find((l) => l.id === rk.line_id);
                  const ord = data.orders.find((o) => o.id === rk.order_style_id);
                  const gates: Array<{
                    key: keyof Pick<
                      typeof rk,
                      | 'pattern_status'
                      | 'sample_status'
                      | 'fabrics_status'
                      | 'accessories_status'
                      | 'machines_folders_status'
                      | 'special_ops_status'
                      | 'emb_print_status'
                    >;
                    val: GateStatus;
                  }> = [
                    { key: 'pattern_status', val: rk.pattern_status },
                    { key: 'sample_status', val: rk.sample_status },
                    { key: 'fabrics_status', val: rk.fabrics_status },
                    { key: 'accessories_status', val: rk.accessories_status },
                    { key: 'machines_folders_status', val: rk.machines_folders_status },
                    { key: 'special_ops_status', val: rk.special_ops_status },
                    { key: 'emb_print_status', val: rk.emb_print_status },
                  ];
                  return (
                    <tr key={rk.id} className="group hover:bg-slate-50">
                      <td className="sticky left-0 z-10 whitespace-nowrap bg-white px-3 py-3 shadow-[1px_0_0_#e2e8f0] group-hover:bg-slate-50">
                        <div className="font-bold text-slate-900">Line {line?.code}</div>
                        <StatusBadge
                          label={rk.slot_type === 'RUNNING' ? 'Running' : rk.slot_type === 'NEXT_1' ? 'Next 1' : 'Next 2'}
                          tone={rk.slot_type === 'RUNNING' ? 'success' : 'info'}
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-900">{ord?.style_id ?? '—'}</td>
                      <td className="tnum whitespace-nowrap px-3 py-3 text-slate-600">
                        <div>{rk.bpcd}</div>
                        <div className="text-[10px] text-slate-400">{rk.pcd}</div>
                      </td>
                      <td className="tnum whitespace-nowrap px-3 py-3 text-slate-700">
                        <div>{rk.sew_start}</div>
                        <div className="text-[10px] text-slate-500">→ {rk.sew_complete}</div>
                      </td>
                      <td className="tnum whitespace-nowrap px-3 py-3 font-semibold text-slate-800">{rk.ship_date}</td>
                      {gates.map((g) => (
                        <td key={g.key} className="px-1.5 py-3 text-center">
                          <button
                            disabled={!canEdit}
                            onClick={() => onCycleRiskGate(rk.id, g.key)}
                            className={`inline-flex min-h-[36px] min-w-[54px] items-center justify-center rounded-md border px-2.5 py-1.5 text-[11px] font-bold transition ${gatePill(g.val)} ${canEdit ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                          >
                            {g.val}
                          </button>
                        </td>
                      ))}
                      <td className="max-w-[210px] px-3 py-3 text-slate-600">{rk.remarks}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: TIME & ACTION (T&A) CALENDAR */}
      {tab === 'ta' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {data.orders.map((o) => (
              <button
                key={o.id}
                onClick={() => setSelectedOrderId(o.id)}
                className={`rounded-lg border px-3.5 py-2 text-xs font-semibold ${
                  o.id === selectedOrderId ? 'border-[#087F8C] bg-teal-50 text-teal-800' : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                {o.style_id} · {o.buyer}
              </button>
            ))}
          </div>

          {selectedOrder && (
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-sm sm:grid-cols-6">
              <div><span className="text-[10px] uppercase text-slate-400">Style</span><div className="font-bold">{selectedOrder.style_id}</div></div>
              <div><span className="text-[10px] uppercase text-slate-400">Buyer</span><div className="font-bold">{selectedOrder.buyer}</div></div>
              <div><span className="text-[10px] uppercase text-slate-400">PO</span><div className="font-mono font-bold text-teal-700">{selectedOrder.po_no}</div></div>
              <div><span className="text-[10px] uppercase text-slate-400">Item</span><div className="font-semibold">{selectedOrder.item_category}</div></div>
              <div><span className="text-[10px] uppercase text-slate-400">Colors</span><div className="font-semibold">{selectedOrder.colors}</div></div>
              <div><span className="text-[10px] uppercase text-slate-400">Qty / Ship</span><div className="tnum font-bold">{selectedOrder.qty.toLocaleString()} · {selectedOrder.ex_factory}</div></div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            {canEdit && (
              <form onSubmit={handleAddTaSubmit} className="flex flex-wrap items-end gap-2.5 border-b border-slate-200 px-4 py-3 text-xs">
                <label className="flex min-w-[190px] flex-1 flex-col gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Milestone Activity</span>
                  <input value={activity} onChange={(e) => setActivity(e.target.value)} placeholder="e.g., Fabric In-House" required className="w-full rounded-lg border border-slate-200 px-3 py-1.5" />
                </label>
                <label className="flex w-32 flex-col gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Dependency</span>
                  <input value={deps} onChange={(e) => setDeps(e.target.value)} placeholder="e.g., PO Confirm" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                </label>
                <label className="flex w-24 flex-col gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Offset Days</span>
                  <input type="number" value={offsetDays} onChange={(e) => setOffsetDays(Number(e.target.value))} className="w-full rounded-lg border border-slate-200 px-2 py-1.5" title="Offset days from ship date" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Target Date</span>
                  <input type="date" value={calDate} onChange={(e) => setCalDate(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1.5" />
                </label>
                <label className="flex w-36 flex-col gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Responsible Dept</span>
                  <input value={responsible} onChange={(e) => setResponsible(e.target.value)} placeholder="e.g., Merchandising" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                </label>
                <button type="submit" className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#087F8C] px-3.5 py-1.5 font-bold text-white hover:bg-[#06636D]">
                  <Plus className="h-3.5 w-3.5" /> Add T&amp;A
                </button>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">SL</th>
                    <th className="px-4 py-3">Activity</th>
                    <th className="px-4 py-3">Dependencies</th>
                    <th className="px-4 py-3">Offset</th>
                    <th className="px-4 py-3">Calendar Date</th>
                    <th className="px-4 py-3">Revised Date</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Responsible</th>
                    <th className="px-4 py-3">Remarks</th>
                    {canEdit && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orderMilestones.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="tnum px-4 py-3 font-mono text-slate-500">{m.seq}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{m.activity}</td>
                      <td className="px-4 py-3 text-slate-600">{m.dependencies}</td>
                      <td className="tnum px-4 py-3 font-mono">{m.offset_days}d</td>
                      <td className="tnum px-4 py-3">{m.calendar_date}</td>
                      <td className="tnum px-4 py-3 text-amber-700">{m.revised_date ?? '—'}</td>
                      <td className="px-4 py-3">
                        <button
                          disabled={!canEdit}
                          onClick={() => onToggleTaStatus(m.id)}
                          className={`inline-flex min-h-[36px] items-center ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}
                        >
                          <StatusBadge
                            label={m.status}
                            tone={m.status === 'DONE' ? 'success' : m.status === 'DELAYED' ? 'danger' : m.status === 'IN_PROGRESS' ? 'info' : 'neutral'}
                          />
                        </button>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-700">{m.responsible}</td>
                      <td className="px-4 py-3 text-slate-600">{m.remarks || '—'}</td>
                      {canEdit && (
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteTa(m.id)}
                            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                            aria-label="Delete milestone"
                            title="Delete milestone"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {orderMilestones.length === 0 && (
                    <tr>
                      <td colSpan={canEdit ? 10 : 9} className="px-4 py-8 text-center text-slate-500">
                        No T&amp;A milestones logged for this style yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SAMPLE ROOM PLAN */}
      {tab === 'sample' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-6">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm">
              <div className="text-[10px] font-bold uppercase text-slate-400">Sample Staff</div>
              <div className="tnum mt-1 flex items-center gap-2 font-bold text-slate-900">
                <input type="number" min={1} value={sampleOps} onChange={(e) => handleSampleOpsChange(Number(e.target.value))} className="w-12 rounded border border-slate-200 px-1.5 py-0.5 text-center" /> op +
                <input type="number" min={0} value={sampleHelpers} onChange={(e) => handleSampleHelpersChange(Number(e.target.value))} className="w-12 rounded border border-slate-200 px-1.5 py-0.5 text-center" /> hlp
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm">
              <div className="text-[10px] font-bold uppercase text-slate-400">Daily Capacity</div>
              <div className="mt-1 flex items-center gap-1.5">
                <input type="number" min={1} value={sampleCapacity} onChange={(e) => setSampleCapacity(Number(e.target.value))} className="tnum w-16 rounded border border-slate-200 px-2 py-0.5 font-extrabold text-teal-700" />
                <span className="text-[11px] text-slate-500">pcs/day</span>
              </div>
              <div className="mt-0.5 text-[10px] text-slate-400">Auto from staff (8h·45%·25m)</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm">
              <div className="text-[10px] font-bold uppercase text-slate-400">Dev / Fit</div>
              <div className="tnum mt-1 text-lg font-extrabold text-slate-900">{sampleTotals.dev} / {sampleTotals.fit}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm">
              <div className="text-[10px] font-bold uppercase text-slate-400">PP / Size Set</div>
              <div className="tnum mt-1 text-lg font-extrabold text-slate-900">{sampleTotals.pp} / {sampleTotals.sizeSet}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm">
              <div className="text-[10px] font-bold uppercase text-slate-400">Grand Total</div>
              <div className="tnum mt-1 text-lg font-extrabold text-teal-700">{sampleTotals.grand} pcs</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-sm">
              <div className="text-[10px] font-bold uppercase text-slate-400">Capacity (+/-)</div>
              <div className={`tnum mt-1 text-lg font-extrabold ${sampleTotals.variance < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                {sampleTotals.variance >= 0 ? `+${sampleTotals.variance}` : sampleTotals.variance}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            {canEdit && (
              <form onSubmit={handleAddSampleSubmit} className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3 text-xs">
                <input value={smpBuyer} onChange={(e) => setSmpBuyer(e.target.value)} placeholder="Buyer" className="w-32 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                <input value={smpStyle} onChange={(e) => setSmpStyle(e.target.value)} placeholder="Style ID" required className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                <input value={smpItem} onChange={(e) => setSmpItem(e.target.value)} placeholder="Item" className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                <select value={smpType} onChange={(e) => setSmpType(e.target.value as SamplePlanItem['sample_type'])} className="rounded-lg border border-slate-200 px-2.5 py-1.5">
                  <option value="DEVELOPMENT">Development</option>
                  <option value="FIT">Fit Sample</option>
                  <option value="PP">PP Sample</option>
                  <option value="SIZE_SET">Size Set</option>
                </select>
                <input type="date" value={smpPlanDate} onChange={(e) => setSmpPlanDate(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1.5" title="Plan Date" />
                <input type="number" min={1} value={smpQty} onChange={(e) => setSmpQty(Number(e.target.value))} className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5" />
                <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#087F8C] px-3 py-1.5 font-bold text-white hover:bg-[#06636D]">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Add Sample
                </button>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Buyer</th>
                    <th className="px-4 py-3">Style</th>
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3">Sample Stage</th>
                    <th className="px-4 py-3">Plan Date</th>
                    <th className="px-4 py-3">Qty</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Remarks</th>
                    {canEdit && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.samplePlan.map((sp) => (
                    <tr key={sp.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold text-slate-900">{sp.buyer}</td>
                      <td className="px-4 py-3 font-bold text-teal-700">{sp.style_id}</td>
                      <td className="px-4 py-3">{sp.item}</td>
                      <td className="px-4 py-3"><StatusBadge label={sp.sample_type.replace('_', ' ')} tone="info" /></td>
                      <td className="tnum px-4 py-3">{sp.plan_date}</td>
                      <td className="tnum px-4 py-3 font-bold">{sp.qty}</td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => onCycleSampleStatus(sp.id)}
                          className={`inline-flex min-h-[36px] items-center ${canEdit ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                          title={canEdit ? 'Click to cycle status (PLANNED → SEWING → SUBMITTED → APPROVED)' : undefined}
                        >
                          <StatusBadge
                            label={sp.status}
                            tone={sp.status === 'APPROVED' ? 'success' : sp.status === 'SEWING' ? 'warning' : sp.status === 'SUBMITTED' ? 'info' : 'neutral'}
                          />
                        </button>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{sp.remarks || '—'}</td>
                      {canEdit && (
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteSample(sp.id)}
                            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                            aria-label="Delete sample item"
                            title="Delete sample item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {data.samplePlan.length === 0 && (
                    <tr>
                      <td colSpan={canEdit ? 9 : 8} className="px-4 py-8 text-center text-slate-500">
                        No samples scheduled yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
