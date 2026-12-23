import React, { useState } from 'react';
import { BookOpen, Plus } from 'lucide-react';
import type { ErpDataset, SewingLine, Shift, UserRole } from '../types/erp';
import { directManpower } from '../lib/ieFormulas';
import { StatusBadge } from '../components/StatusBadge';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddLine: (line: Omit<SewingLine, 'id'>) => void;
  onAddShift: (shift: Omit<Shift, 'id'>) => void;
}

export const MasterDataPage: React.FC<Props> = ({ data, role, onAddLine, onAddShift }) => {
  const isAdmin = role === 'admin';
  const [lineCode, setLineCode] = useState('');
  const [floorId, setFloorId] = useState(data.floors[0]?.id ?? '');
  const [machines, setMachines] = useState(40);
  const [stdOps, setStdOps] = useState(32);
  const [stdHlp, setStdHlp] = useState(6);

  const [shiftName, setShiftName] = useState('');
  const [shiftHours, setShiftHours] = useState(8);

  const handleAddLine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !lineCode.trim()) return;
    onAddLine({
      code: lineCode.trim().toUpperCase(),
      floor_id: floorId,
      machines,
      std_operators: stdOps,
      std_helpers: stdHlp,
      active: true,
    });
    setLineCode('');
  };

  const handleAddShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !shiftName.trim()) return;
    onAddShift({
      name: shiftName.trim(),
      start_time: '08:00',
      end_time: '17:00',
      break_min: 60,
      net_hours: shiftHours,
      crosses_midnight: false,
      active: true,
    });
    setShiftName('');
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">Configuration &amp; Standards</div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">Master Data &amp; Planning Department SOPs</h2>
        <p className="text-xs text-slate-500">
          Manage sewing lines, shifts, holidays, and review the active Production &amp; Planning Department calculation standards.
        </p>
      </div>

      {/* Sewing Lines & Shifts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Sewing Line Configuration</h3>
              <p className="text-xs text-slate-500">Dynamic line master · helper-inclusive manpower</p>
            </div>
            <StatusBadge label={`${data.lines.length} Lines`} tone="info" />
          </div>

          {isAdmin && (
            <form onSubmit={handleAddLine} className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <input value={lineCode} onChange={(e) => setLineCode(e.target.value)} placeholder="Code (E)" required className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5" />
              <select value={floorId} onChange={(e) => setFloorId(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1.5">
                {data.floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              <input type="number" min={1} value={machines} onChange={(e) => setMachines(Number(e.target.value))} className="w-16 rounded-lg border border-slate-200 px-2 py-1.5" title="Machines" />
              <input type="number" min={1} value={stdOps} onChange={(e) => setStdOps(Number(e.target.value))} className="w-14 rounded-lg border border-slate-200 px-2 py-1.5" title="Operators" />
              <input type="number" min={0} value={stdHlp} onChange={(e) => setStdHlp(Number(e.target.value))} className="w-14 rounded-lg border border-slate-200 px-2 py-1.5" title="Helpers" />
              <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#087F8C] px-3 py-1.5 font-bold text-white">
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </form>
          )}

          <table className="w-full text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Line</th>
                <th className="px-3 py-2">Floor</th>
                <th className="px-3 py-2">M/Cs</th>
                <th className="px-3 py-2">Op + Hlp = M</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2.5 font-bold">Line {l.code}</td>
                  <td className="px-3 py-2.5 text-slate-600">{data.floors.find((f) => f.id === l.floor_id)?.name}</td>
                  <td className="tnum px-3 py-2.5">{l.machines}</td>
                  <td className="tnum px-3 py-2.5">{l.std_operators}+{l.std_helpers} = <strong>{directManpower(l.std_operators, l.std_helpers)}</strong></td>
                  <td className="px-3 py-2.5"><StatusBadge label={l.active ? 'Active' : 'Inactive'} tone={l.active ? 'success' : 'neutral'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Shift &amp; Working Hours</h3>
              <p className="text-xs text-slate-500">Default 8h base + 2h OT (10h compliance cap)</p>
            </div>
            <StatusBadge label={`${data.shifts.length} Shifts`} tone="info" />
          </div>

          {isAdmin && (
            <form onSubmit={handleAddShift} className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <input value={shiftName} onChange={(e) => setShiftName(e.target.value)} placeholder="Shift Name" required className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5" />
              <input type="number" step="0.5" min={1} max={14} value={shiftHours} onChange={(e) => setShiftHours(Number(e.target.value))} className="w-20 rounded-lg border border-slate-200 px-2 py-1.5" />
              <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#087F8C] px-3 py-1.5 font-bold text-white">
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </form>
          )}

          <table className="w-full text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Shift</th>
                <th className="px-3 py-2">Window</th>
                <th className="px-3 py-2">Break</th>
                <th className="px-3 py-2">Net Hrs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.shifts.map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2.5 font-semibold text-slate-900">{s.name}</td>
                  <td className="tnum px-3 py-2.5 text-slate-600">{s.start_time}–{s.end_time}</td>
                  <td className="tnum px-3 py-2.5">{s.break_min}m</td>
                  <td className="tnum px-3 py-2.5 font-bold">
                    {s.net_hours}h {s.net_hours > 10 && <span className="text-[10px] text-amber-600">(OT Warn)</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Active Production & Planning Department Standards Reference */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-teal-600" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">Production &amp; Planning Department Standards (Active Rules)</h3>
            <p className="text-xs text-slate-500">
              Automatically enforced across Capacity Booking, Line Loading Gantt, and IE Standards.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Peak Plan Efficiency */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
            <h4 className="mb-2 font-bold text-slate-900">1. Peak Production Plan Efficiency</h4>
            <table className="w-full text-left text-[11px]">
              <thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-1">SMV Range</th><th className="py-1 text-right">Plan Eff %</th></tr></thead>
              <tbody className="divide-y divide-slate-200/70">
                <tr><td className="py-1.5">4.50 – 14.00 min</td><td className="tnum py-1.5 text-right font-bold text-teal-700">65%</td></tr>
                <tr><td className="py-1.5">14.01 – 20.00 min</td><td className="tnum py-1.5 text-right font-bold text-teal-700">55%</td></tr>
                <tr><td className="py-1.5">Above 20.00 min</td><td className="tnum py-1.5 text-right font-bold text-teal-700">50%</td></tr>
              </tbody>
            </table>
          </div>

          {/* New Style Ladder */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
            <h4 className="mb-2 font-bold text-slate-900">2. New Style Planning Ladder</h4>
            <table className="w-full text-left text-[11px]">
              <thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-1">SMV</th><th className="py-1 text-right">D1 / D2 / D3 / D4</th></tr></thead>
              <tbody className="divide-y divide-slate-200/70">
                <tr><td className="py-1.5">4.5 – 6.5</td><td className="tnum py-1.5 text-right font-semibold">60 / 80 / 100%</td></tr>
                <tr><td className="py-1.5">7.0 – 10.0</td><td className="tnum py-1.5 text-right font-semibold">50 / 80 / 100%</td></tr>
                <tr><td className="py-1.5">11.0 – 20.0</td><td className="tnum py-1.5 text-right font-semibold">50 / 70 / 80 / 100%</td></tr>
                <tr><td className="py-1.5">Above 20.0</td><td className="tnum py-1.5 text-right font-semibold">40 / 60 / 80 / 100%</td></tr>
              </tbody>
            </table>
          </div>

          {/* Repeat Style Ladder & Feeding Time */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
            <h4 className="mb-2 font-bold text-slate-900">3. Repeat Style (≤6 Wks) &amp; Feeding</h4>
            <table className="w-full text-left text-[11px]">
              <thead><tr className="border-b border-slate-200 text-slate-500"><th className="py-1">SMV</th><th className="py-1 text-right">D1 / D2 / D3</th></tr></thead>
              <tbody className="divide-y divide-slate-200/70">
                <tr><td className="py-1.5">4.5 – 6.5</td><td className="tnum py-1.5 text-right font-semibold">80 / 100%</td></tr>
                <tr><td className="py-1.5">7.0 – 10.0</td><td className="tnum py-1.5 text-right font-semibold">70 / 100%</td></tr>
                <tr><td className="py-1.5">11.0 – 20.0</td><td className="tnum py-1.5 text-right font-semibold">70 / 80 / 100%</td></tr>
                <tr><td className="py-1.5">Above 20.0</td><td className="tnum py-1.5 text-right font-semibold">60 / 80 / 100%</td></tr>
              </tbody>
            </table>
            <div className="mt-2.5 border-t border-slate-200 pt-2 text-[11px] text-slate-700">
              <div><strong>Feeding Time:</strong> Total SMV × 20 (+20% if Easy→Critical)</div>
              <div className="mt-0.5"><strong>First Day Rule:</strong> Prev balance &gt; 75% day output → Next day</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
