import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ErpDataset,
  MachineAsset,
  MachineAssetCategory,
  UserRole,
} from '../types/erp';
import { computeMachinePoolStatus, fmtInt, fmtPct } from '../lib/ieFormulas';
import { downloadCsv } from '../lib/exportCsv';
import { TODAY_ISO } from '../data/seedData';
import { StatusBadge } from '../components/StatusBadge';

interface Props {
  data: ErpDataset;
  role: UserRole;
  machineTableMissing?: boolean;
  onSaveMachine: (asset: Omit<MachineAsset, 'id'>, editId?: string) => void;
  onDeleteMachine: (id: string) => void;
  onOpenImport?: () => void;
}

const MACHINE_TYPE_SUGGESTIONS = [
  'SNLS',
  'DNLS',
  '4T OL',
  '5T OL',
  'FOFA',
  'Flatlock',
  'BH/BA',
  'Bartack',
  'Kansai',
  'Fusing',
  'Snap',
];

export const MachinePoolPage: React.FC<Props> = ({
  data,
  role,
  machineTableMissing = false,
  onSaveMachine,
  onDeleteMachine,
  onOpenImport,
}) => {
  const canWrite = role === 'admin' || role === 'planner' || role === 'ie';
  const [query, setQuery] = useState('');
  const [filterCat, setFilterCat] = useState<'ALL' | 'MACHINE' | 'FOLDER' | 'SHORTAGE'>('ALL');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<MachineAsset | null>(null);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<MachineAssetCategory>('MACHINE');
  const [machineType, setMachineType] = useState('SNLS');
  const [totalQty, setTotalQty] = useState(10);
  const [maintQty, setMaintQty] = useState(0);
  const [manualAllocQty, setManualAllocQty] = useState(0);
  const [location, setLocation] = useState('Floor 1');
  const [remarks, setRemarks] = useState('');

  // Auto-calculate active OB machine demand from all non-expired line loading plans
  const obDemandByMachineType = useMemo(() => {
    const map = new Map<string, { qty: number; lines: Set<string> }>();
    const activePlans = data.plans.filter((pl) => pl.projected_end >= TODAY_ISO);
    const lineCodeById = new Map(data.lines.map((l) => [l.id, l.code]));

    activePlans.forEach((plan) => {
      const ops = data.operations.filter((op) => op.standard_id === plan.standard_id);
      const lineCode = lineCodeById.get(plan.line_id) ?? plan.line_id;
      ops.forEach((op) => {
        const key = op.machine.trim().toUpperCase();
        if (!key || key === 'MANUAL' || key === 'HELPER') return;
        const entry = map.get(key) ?? { qty: 0, lines: new Set<string>() };
        entry.qty += Math.max(0, op.workers);
        entry.lines.add(`Line ${lineCode}`);
        map.set(key, entry);
      });
    });
    return map;
  }, [data.plans, data.operations, data.lines]);

  const enriched = useMemo(() => {
    return data.machinePool.map((asset) => {
      const key = asset.machine_type.trim().toUpperCase();
      const obInfo = asset.category === 'MACHINE' ? obDemandByMachineType.get(key) : undefined;
      const obAutoDemand = obInfo?.qty ?? 0;
      const status = computeMachinePoolStatus({
        totalQty: asset.total_qty,
        inMaintenanceQty: asset.in_maintenance_qty,
        obAutoDemand,
        manualAllocatedQty: asset.allocated_manual_qty,
      });
      return {
        asset,
        obAutoDemand,
        obLines: obInfo ? Array.from(obInfo.lines).join(', ') : '',
        status,
      };
    });
  }, [data.machinePool, obDemandByMachineType]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter((row) => {
      if (filterCat === 'MACHINE' && row.asset.category !== 'MACHINE') return false;
      if (filterCat === 'FOLDER' && row.asset.category !== 'FOLDER') return false;
      if (filterCat === 'SHORTAGE' && !row.status.isShortage) return false;
      if (!q) return true;
      return (
        row.asset.code.toLowerCase().includes(q) ||
        row.asset.name.toLowerCase().includes(q) ||
        row.asset.machine_type.toLowerCase().includes(q) ||
        row.asset.location.toLowerCase().includes(q)
      );
    });
  }, [enriched, query, filterCat]);

  const kpis = useMemo(() => {
    const machines = enriched.filter((r) => r.asset.category === 'MACHINE');
    const folders = enriched.filter((r) => r.asset.category === 'FOLDER');
    const totalMachines = machines.reduce((s, r) => s + r.asset.total_qty, 0);
    const availMachines = machines.reduce((s, r) => s + r.status.availableQty, 0);
    const maintMachines = machines.reduce((s, r) => s + r.asset.in_maintenance_qty, 0);
    const demandMachines = machines.reduce((s, r) => s + r.status.effectiveDemand, 0);
    const totalFolders = folders.reduce((s, r) => s + r.asset.total_qty, 0);
    const availFolders = folders.reduce((s, r) => s + r.status.availableQty, 0);
    const shortages = enriched.filter((r) => r.status.isShortage);
    const fleetUtil = availMachines > 0 ? (demandMachines / availMachines) * 100 : 0;
    return {
      totalMachines,
      availMachines,
      maintMachines,
      totalFolders,
      availFolders,
      shortageCount: shortages.length,
      fleetUtil,
    };
  }, [enriched]);

  const chartData = useMemo(
    () =>
      enriched
        .filter((r) => r.asset.category === 'MACHINE')
        .map((r) => ({
          type: r.asset.machine_type,
          Available: r.status.availableQty,
          Demand: r.status.effectiveDemand,
          Maintenance: r.asset.in_maintenance_qty,
        })),
    [enriched],
  );

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setCategory('MACHINE');
    setMachineType('SNLS');
    setTotalQty(10);
    setMaintQty(0);
    setManualAllocQty(0);
    setLocation('Floor 1');
    setRemarks('');
    setShowModal(true);
  };

  const openEdit = (asset: MachineAsset) => {
    setEditing(asset);
    setCode(asset.code);
    setName(asset.name);
    setCategory(asset.category);
    setMachineType(asset.machine_type);
    setTotalQty(asset.total_qty);
    setMaintQty(asset.in_maintenance_qty);
    setManualAllocQty(asset.allocated_manual_qty);
    setLocation(asset.location);
    setRemarks(asset.remarks);
    setShowModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    onSaveMachine(
      {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        category,
        machine_type: machineType.trim() || 'SNLS',
        total_qty: Math.max(0, totalQty),
        in_maintenance_qty: Math.max(0, maintQty),
        allocated_manual_qty: Math.max(0, manualAllocQty),
        location: location.trim() || 'Main Floor',
        remarks: remarks.trim(),
      },
      editing?.id,
    );
    setShowModal(false);
    setEditing(null);
  };

  const handleExport = () => {
    downloadCsv(`garments_mes_machine_folder_pool_${TODAY_ISO}.csv`, [
      [
        'Code',
        'Category',
        'Name',
        'Machine Type',
        'Total Qty',
        'In Maintenance',
        'Available',
        'OB Auto Demand',
        'Manual Allocated',
        'Total Demand',
        'Surplus / Shortage',
        'Utilization %',
        'Location',
        'Remarks',
      ],
      ...filtered.map((r) => [
        r.asset.code,
        r.asset.category,
        r.asset.name,
        r.asset.machine_type,
        r.asset.total_qty,
        r.asset.in_maintenance_qty,
        r.status.availableQty,
        r.obAutoDemand,
        r.asset.allocated_manual_qty,
        r.status.effectiveDemand,
        r.status.surplusOrShortage,
        r.status.utilizationPct.toFixed(1),
        r.asset.location,
        r.asset.remarks,
      ]),
    ]);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
            IE &amp; Maintenance Resource Pool
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Machine &amp; Folder Pool
          </h2>
          <p className="text-xs text-slate-500">
            Live factory inventory cross-checked against active Line Loading OB machine requirements to flag shortages before style changeover.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" /> Export CSV
          </button>
          {canWrite && onOpenImport && (
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3.5 text-xs font-bold text-teal-800 hover:bg-teal-100"
            >
              <Upload className="h-4 w-4" /> Bulk Import Excel/CSV
            </button>
          )}
          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white shadow-sm hover:bg-[#06636D]"
            >
              <Plus className="h-4 w-4" /> Add Machine / Folder
            </button>
          )}
        </div>
      </div>

      {machineTableMissing && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <strong>Supabase Migration 006 Required:</strong> Table <code>machine_pool</code> is not yet created in Supabase. Run{' '}
            <code>supabase/migrations/006_machine_folder_pool.sql</code> in Supabase SQL Editor to enable cloud sync for Machine &amp; Folder Pool.
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Sewing Machines Available</span>
            <Cpu className="h-4 w-4 text-teal-600" />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">
            {fmtInt(kpis.availMachines)}{' '}
            <span className="text-sm font-semibold text-slate-400">/ {fmtInt(kpis.totalMachines)}</span>
          </div>
          <div className="mt-1 text-[11px] text-amber-700">
            {kpis.maintMachines} unit(s) in maintenance
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Folders &amp; Attachments</span>
            <Wrench className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">
            {fmtInt(kpis.availFolders)}{' '}
            <span className="text-sm font-semibold text-slate-400">/ {fmtInt(kpis.totalFolders)}</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">IE Folder Crib &amp; Line Guides</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Active Shortages</span>
            {kpis.shortageCount > 0 ? (
              <AlertTriangle className="h-4 w-4 text-red-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            )}
          </div>
          <div
            className={`tnum mt-2 text-2xl font-extrabold ${
              kpis.shortageCount > 0 ? 'text-red-600' : 'text-emerald-700'
            }`}
          >
            {kpis.shortageCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {kpis.shortageCount > 0
              ? 'Items exceeding available stock'
              : 'All lines fully covered'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Machine Fleet Utilization</div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">
            {fmtPct(kpis.fleetUtil)}
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full ${
                kpis.fleetUtil > 100
                  ? 'bg-red-500'
                  : kpis.fleetUtil >= 85
                    ? 'bg-amber-500'
                    : 'bg-teal-600'
              }`}
              style={{ width: `${Math.min(100, kpis.fleetUtil)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Availability vs Demand Chart */}
      {chartData.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Machine Availability vs Live Demand (OB + Manual Allocation)
              </h3>
              <p className="text-xs text-slate-500">
                Automatic demand pulls from active Line Loading plans with approved/draft Operation Bulletins.
              </p>
            </div>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="type" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="Available" fill="#087F8C" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Demand" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Maintenance" fill="#EF4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search code, machine/folder name, type, or location..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-[#087F8C]"
          />
        </div>
        <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
          {(
            [
              ['ALL', 'All Assets'],
              ['MACHINE', 'Machines'],
              ['FOLDER', 'Folders'],
              ['SHORTAGE', `Shortages (${kpis.shortageCount})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilterCat(id)}
              className={`min-h-[34px] rounded-lg px-3 ${
                filterCat === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Inventory Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Code &amp; Asset</th>
              <th className="px-4 py-3">Category / Type</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3 text-right">Maint.</th>
              <th className="px-4 py-3 text-right">Available</th>
              <th className="px-4 py-3 text-right">Demand (OB + Floor)</th>
              <th className="px-4 py-3 text-right">Balance</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Location &amp; Notes</th>
              {canWrite && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map(({ asset, obAutoDemand, obLines, status }) => (
              <tr
                key={asset.id}
                className={status.isShortage ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-slate-50'}
              >
                <td className="px-4 py-3">
                  <div className="font-mono text-[11px] font-bold text-teal-700">{asset.code}</div>
                  <div className="font-semibold text-slate-900">{asset.name}</div>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge
                    label={asset.category === 'MACHINE' ? 'Machine' : 'Folder'}
                    tone={asset.category === 'MACHINE' ? 'info' : 'neutral'}
                  />
                  <div className="mt-1 text-[11px] font-semibold text-slate-600">{asset.machine_type}</div>
                </td>
                <td className="tnum px-4 py-3 text-right font-semibold">{asset.total_qty}</td>
                <td className="tnum px-4 py-3 text-right text-amber-700">
                  {asset.in_maintenance_qty > 0 ? asset.in_maintenance_qty : '0'}
                </td>
                <td className="tnum px-4 py-3 text-right font-bold text-slate-900">
                  {status.availableQty}
                </td>
                <td className="tnum px-4 py-3 text-right">
                  <div className="font-bold text-slate-900">{status.effectiveDemand}</div>
                  <div className="text-[10px] text-slate-500">
                    {obAutoDemand > 0 ? `OB: ${obAutoDemand} (${obLines})` : 'OB: 0'} + Floor:{' '}
                    {asset.allocated_manual_qty}
                  </div>
                </td>
                <td
                  className={`tnum px-4 py-3 text-right font-extrabold ${
                    status.isShortage
                      ? 'text-red-600'
                      : status.surplusOrShortage === 0
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                  }`}
                >
                  {status.surplusOrShortage > 0
                    ? `+${status.surplusOrShortage}`
                    : status.surplusOrShortage}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge
                    label={
                      status.isShortage
                        ? `Shortage (${fmtPct(status.utilizationPct, 0)})`
                        : status.utilizationPct >= 85
                          ? `Tight (${fmtPct(status.utilizationPct, 0)})`
                          : `Ready (${fmtPct(status.utilizationPct, 0)})`
                    }
                    tone={
                      status.isShortage
                        ? 'danger'
                        : status.utilizationPct >= 85
                          ? 'warning'
                          : 'success'
                    }
                  />
                </td>
                <td className="px-4 py-3 text-[11px] text-slate-600">
                  <div className="font-semibold text-slate-800">{asset.location}</div>
                  {asset.remarks && <div className="max-w-[220px] truncate text-slate-500">{asset.remarks}</div>}
                </td>
                {canWrite && (
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(asset)}
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        title="Edit asset"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Delete ${asset.code} — ${asset.name}?`)) {
                            onDeleteMachine(asset.id);
                          }
                        }}
                        className="rounded p-1.5 text-red-600 hover:bg-red-50"
                        title="Delete asset"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={canWrite ? 10 : 9} className="px-4 py-8 text-center text-slate-400">
                  No machines or folders match the current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSubmit}
            className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              {editing ? `Edit ${editing.code}` : 'Add Machine or Folder Asset'}
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-700">Asset Code</span>
                <input
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="e.g. MC-SNLS / FD-PIPING"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as MachineAssetCategory)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                >
                  <option value="MACHINE">Sewing / Special Machine</option>
                  <option value="FOLDER">Folder / Attachment / Guide</option>
                </select>
              </label>
              <label className="col-span-2 block">
                <span className="font-semibold text-slate-700">Asset Name</span>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Single Needle Lockstitch / 18mm Welt Folder"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Machine Type (OB Match)</span>
                <input
                  required
                  list="machine-type-suggestions"
                  value={machineType}
                  onChange={(e) => setMachineType(e.target.value)}
                  placeholder="e.g. SNLS, 4T OL, FOFA"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
                <datalist id="machine-type-suggestions">
                  {MACHINE_TYPE_SUGGESTIONS.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Location / Crib</span>
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Total Factory Qty</span>
                <input
                  type="number"
                  min={0}
                  required
                  value={totalQty}
                  onChange={(e) => setTotalQty(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">In Maintenance / Faulty</span>
                <input
                  type="number"
                  min={0}
                  value={maintQty}
                  onChange={(e) => setMaintQty(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
              <label className="col-span-2 block">
                <span className="font-semibold text-slate-700">
                  Manual / Other Lines Allocated Qty
                </span>
                <input
                  type="number"
                  min={0}
                  value={manualAllocQty}
                  onChange={(e) => setManualAllocQty(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
                <span className="mt-0.5 block text-[10px] text-slate-500">
                  For Machines, OB operations from active plans are added automatically on top of this floor baseline.
                </span>
              </label>
              <label className="col-span-2 block">
                <span className="font-semibold text-slate-700">Remarks</span>
                <input
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Spare parts, brand/model, or upcoming changeover note..."
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setEditing(null);
                }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#087F8C] px-4 py-2 text-xs font-bold text-white hover:bg-[#06636D]"
              >
                {editing ? 'Update Asset' : 'Save Asset'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
