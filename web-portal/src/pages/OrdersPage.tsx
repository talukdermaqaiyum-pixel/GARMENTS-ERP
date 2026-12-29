import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Layers,
  Pencil,
  Plus,
  Search,
  Shirt,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ErpDataset, OrderStyle, StyleComplexity, UserRole } from '../types/erp';
import {
  addDaysIso,
  fmtInt,
  fmtNum,
  knitFabricKg,
  requiredMinutes,
  standardPeakPlanEffPct,
} from '../lib/ieFormulas';
import {
  ORDER_STATUS_OPTIONS,
  getOrderAllocationSummary,
} from '../lib/orderLifecycle';
import { StatusBadge } from '../components/StatusBadge';
import { downloadCsv } from '../lib/exportCsv';
import { TODAY_ISO } from '../data/seedData';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddOrder: (order: Omit<OrderStyle, 'id'>, initialSmv: number) => void;
  onUpdateOrder: (orderId: string, updates: Omit<OrderStyle, 'id'>) => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStyle['status']) => void;
  onDeleteOrder: (orderId: string) => void;
  onQuickAssignLine: (orderId: string) => void;
  onQuickOpenIe: (orderId: string) => void;
  onOpenImport?: () => void;
}

const STATUS_SELECT_STYLE: Record<OrderStyle['status'], string> = {
  Open: 'border-slate-200 bg-slate-50 text-slate-700',
  'In Planning': 'border-amber-200 bg-amber-50 text-amber-800',
  Planned: 'border-blue-200 bg-blue-50 text-blue-800',
  Running: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  Completed: 'border-teal-200 bg-teal-50 text-teal-800',
};

export const OrdersPage: React.FC<Props> = ({
  data,
  role,
  onAddOrder,
  onUpdateOrder,
  onUpdateOrderStatus,
  onDeleteOrder,
  onQuickAssignLine,
  onQuickOpenIe,
  onOpenImport,
}) => {
  const canWrite = role === 'admin' || role === 'planner';
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [complexityFilter, setComplexityFilter] = useState('ALL');
  const [showModal, setShowModal] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OrderStyle | null>(null);

  const [buyer, setBuyer] = useState('');
  const [styleId, setStyleId] = useState('');
  const [poNo, setPoNo] = useState('');
  const [itemCategory, setItemCategory] = useState('Woven Shirt');
  const [commodity, setCommodity] = useState<'WOVEN' | 'KNIT'>('WOVEN');
  const [complexity, setComplexity] = useState<StyleComplexity>('SEMI_CRITICAL');
  const [colors, setColors] = useState('Navy / White');
  const [qty, setQty] = useState(10000);
  const [initialSmv, setInitialSmv] = useState(16.0);
  const [exFactory, setExFactory] = useState(addDaysIso(TODAY_ISO, 28));
  const [status, setStatus] = useState<OrderStyle['status']>('Open');
  const [gsm, setGsm] = useState(200);
  const [dia, setDia] = useState(36);
  const [lossPct, setLossPct] = useState(6);
  const [bodyArea, setBodyArea] = useState(0.85);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.orders.filter((o) => {
      const mStatus = statusFilter === 'ALL' || o.status === statusFilter;
      const mComp = complexityFilter === 'ALL' || o.complexity === complexityFilter;
      const mQ =
        !q ||
        o.buyer.toLowerCase().includes(q) ||
        o.style_id.toLowerCase().includes(q) ||
        o.po_no.toLowerCase().includes(q) ||
        o.item_category.toLowerCase().includes(q);
      return mStatus && mComp && mQ;
    });
  }, [data.orders, query, statusFilter, complexityFilter]);

  const totalPcs = filtered.reduce((s, o) => s + o.qty, 0);
  const totalReqMin = filtered.reduce((s, o) => {
    const smv = data.standards.find((st) => st.order_style_id === o.id)?.smv ?? 18;
    return s + requiredMinutes(o.qty, smv);
  }, 0);

  const openCreateModal = () => {
    setEditingOrder(null);
    setBuyer('');
    setStyleId('');
    setPoNo('');
    setItemCategory('Woven Shirt');
    setCommodity('WOVEN');
    setComplexity('SEMI_CRITICAL');
    setColors('Navy / White');
    setQty(10000);
    setInitialSmv(16.0);
    setExFactory(addDaysIso(TODAY_ISO, 28));
    setStatus('Open');
    setGsm(200);
    setDia(36);
    setLossPct(6);
    setBodyArea(0.85);
    setShowModal(true);
  };

  const openEditModal = (o: OrderStyle) => {
    setEditingOrder(o);
    setBuyer(o.buyer);
    setStyleId(o.style_id);
    setPoNo(o.po_no);
    setItemCategory(o.item_category);
    setCommodity(o.commodity);
    setComplexity(o.complexity);
    setColors(o.colors);
    setQty(o.qty);
    setExFactory(o.ex_factory);
    setStatus(o.status);
    setGsm(o.gsm || 200);
    setDia(o.dia || 36);
    setLossPct(o.loss_pct || 6);
    setBodyArea(o.body_area_m2 || 0.85);
    setShowModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!buyer.trim() || !styleId.trim() || !poNo.trim()) return;

    const payload: Omit<OrderStyle, 'id'> = {
      buyer: buyer.trim(),
      style_id: styleId.trim().toUpperCase(),
      po_no: poNo.trim().toUpperCase(),
      item_category: itemCategory.trim() || 'Garment',
      commodity,
      complexity,
      colors: colors.trim() || 'Assorted',
      qty: Math.max(1, qty),
      ex_factory: exFactory,
      gsm: commodity === 'KNIT' ? gsm : 0,
      dia: commodity === 'KNIT' ? dia : 0,
      loss_pct: commodity === 'KNIT' ? lossPct : 0,
      body_area_m2: bodyArea,
      status: editingOrder ? status : 'Open',
    };

    if (editingOrder) {
      onUpdateOrder(editingOrder.id, payload);
    } else {
      onAddOrder(payload, Math.max(1, initialSmv));
    }

    setShowModal(false);
    setEditingOrder(null);
  };

  const handleDeleteClick = (o: OrderStyle) => {
    const ok = window.confirm(
      `Delete order ${o.buyer} / ${o.style_id} (${o.po_no})? Linked line loading plans and IE records will also be removed.`,
    );
    if (ok) onDeleteOrder(o.id);
  };

  const handleExport = () => {
    downloadCsv(`garments_mes_orders_${TODAY_ISO}.csv`, [
      [
        'Buyer',
        'Style ID',
        'PO Number',
        'Item',
        'Commodity',
        'Complexity',
        'Qty',
        'Allocated Qty',
        'Remaining Qty',
        'Produced Qty',
        'Assigned Lines',
        'SMV',
        'Peak Plan Eff%',
        'Ex-Factory',
        'Status',
      ],
      ...filtered.map((o) => {
        const std = data.standards.find((s) => s.order_style_id === o.id);
        const alloc = getOrderAllocationSummary(o.id, o.qty, data.plans, data.lines, data.production);
        return [
          o.buyer,
          o.style_id,
          o.po_no,
          o.item_category,
          o.commodity,
          o.complexity,
          o.qty,
          alloc.allocatedQty,
          alloc.remainingQty,
          alloc.producedQty,
          alloc.assignedLineLabel,
          std?.smv ?? 0,
          std ? standardPeakPlanEffPct(std.smv) : 0,
          o.ex_factory,
          o.status,
        ];
      }),
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
            Order Confirmation &amp; Register
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Orders &amp; Styles</h2>
          <p className="text-xs text-slate-500">
            Auto-lifecycle: Open → In Planning (IE) → Planned (Line Load) → Running (Output / Start Date) → Completed. Manual override enabled for Admin/Planner.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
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
              <Upload className="h-4 w-4" /> Import Excel/CSV
            </button>
          )}
          {canWrite && (
            <button
              onClick={openCreateModal}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#087F8C] px-4 text-xs font-bold text-white shadow-sm hover:bg-[#06636D]"
            >
              <Plus className="h-4 w-4" /> New Order
            </button>
          )}
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Active Orders</span>
            <Shirt className="h-4 w-4 text-teal-600" />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">{filtered.length}</div>
          <div className="mt-1 text-[11px] text-slate-500">
            {filtered.filter((o) => o.commodity === 'KNIT').length} Knit · {filtered.filter((o) => o.commodity === 'WOVEN').length} Woven
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Total Order Quantity</span>
            <Layers className="h-4 w-4 text-blue-600" />
          </div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">{fmtInt(totalPcs)} pcs</div>
          <div className="mt-1 text-[11px] text-slate-500">Across filtered buyer POs</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-slate-500">Total Required Earned Minutes</div>
          <div className="tnum mt-2 text-2xl font-extrabold text-slate-900">{fmtInt(totalReqMin)} min</div>
          <div className="mt-1 text-[11px] text-slate-500">
            ≈ {fmtNum(totalReqMin / 60, 0)} standard sewing hours
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search buyer, style ID, PO number, or garment item..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-[#087F8C]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="ALL">All Statuses</option>
          {ORDER_STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>{st}</option>
          ))}
        </select>
        <select
          value={complexityFilter}
          onChange={(e) => setComplexityFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
        >
          <option value="ALL">All Complexities</option>
          <option value="BASIC">Basic</option>
          <option value="SEMI_CRITICAL">Semi-Critical</option>
          <option value="CRITICAL">Critical</option>
        </select>
      </div>

      {/* Order Register Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Buyer</th>
              <th className="px-4 py-3">Style / PO</th>
              <th className="px-4 py-3">Item &amp; Tier</th>
              <th className="px-4 py-3">Qty / Output</th>
              <th className="px-4 py-3">SMV / Peak Eff</th>
              <th className="px-4 py-3">Fabric Info</th>
              <th className="px-4 py-3">Ex-Factory</th>
              <th className="px-4 py-3">Assigned Line(s)</th>
              <th className="px-4 py-3">Status</th>
              {canWrite && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((o) => {
              const std = data.standards.find((s) => s.order_style_id === o.id);
              const alloc = getOrderAllocationSummary(o.id, o.qty, data.plans, data.lines, data.production);
              const fabricKg = o.commodity === 'KNIT' ? knitFabricKg(o.body_area_m2, o.gsm, o.qty, o.loss_pct) : 0;
              const isSmvApproved = std?.status === 'APPROVED';

              return (
                <tr key={o.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold text-slate-900">{o.buyer}</td>
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{o.style_id}</div>
                    <div className="font-mono text-[11px] text-teal-700">{o.po_no}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-800">{o.item_category}</div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <StatusBadge
                        label={o.complexity === 'CRITICAL' ? 'Critical' : o.complexity === 'SEMI_CRITICAL' ? 'Semi-Crit' : 'Basic'}
                        tone={o.complexity === 'CRITICAL' ? 'danger' : o.complexity === 'SEMI_CRITICAL' ? 'warning' : 'success'}
                      />
                    </div>
                  </td>
                  <td className="tnum px-4 py-3">
                    <div className="font-bold text-slate-900">{fmtInt(o.qty)}</div>
                    <div className="mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${alloc.progressPct}%` }}
                      />
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500">
                      Out: {fmtInt(alloc.producedQty)} ({fmtNum(alloc.progressPct, 0)}%)
                    </div>
                  </td>
                  <td className="tnum px-4 py-3">
                    {std ? (
                      <div>
                        <span className="font-bold">{fmtNum(std.smv)}m</span> ·{' '}
                        <span className="text-teal-700">{std.target_eff}%</span>
                        <div className="mt-0.5">
                          <StatusBadge label={std.status} tone={isSmvApproved ? 'success' : 'warning'} />
                        </div>
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3 text-[11px] text-slate-600">
                    {o.commodity === 'KNIT' ? (
                      <div>
                        <span className="font-semibold text-indigo-700">KNIT</span> · {o.gsm} GSM · {o.dia}" Dia
                        <div className="tnum text-[10px] text-slate-500">Est: {fmtInt(fabricKg)} kg ({o.loss_pct}% loss)</div>
                      </div>
                    ) : (
                      <span className="font-semibold text-slate-700">WOVEN · {o.colors}</span>
                    )}
                  </td>
                  <td className="tnum px-4 py-3 font-semibold text-slate-800">{o.ex_factory}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-800">{alloc.assignedLineLabel}</div>
                    {alloc.allocatedQty > 0 ? (
                      <div className={`tnum text-[10px] font-semibold ${alloc.isOverAllocated ? 'text-red-600' : alloc.remainingQty > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {alloc.isOverAllocated
                          ? `Over +${fmtInt(alloc.allocatedQty - o.qty)} pcs`
                          : alloc.remainingQty > 0
                            ? `${fmtInt(alloc.allocatedQty)} alloc · ${fmtInt(alloc.remainingQty)} left`
                            : `Fully allocated`}
                      </div>
                    ) : (
                      <div className="text-[10px] text-slate-400">Not loaded yet</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {canWrite ? (
                      <select
                        aria-label={`Change status for ${o.style_id}`}
                        value={o.status}
                        onChange={(e) => onUpdateOrderStatus(o.id, e.target.value as OrderStyle['status'])}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-bold outline-none focus:ring-2 focus:ring-teal-500/30 ${STATUS_SELECT_STYLE[o.status]}`}
                      >
                        {ORDER_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st} className="bg-white text-slate-800">
                            {st}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <StatusBadge
                        label={o.status}
                        tone={o.status === 'Running' ? 'success' : o.status === 'Planned' ? 'info' : o.status === 'Completed' ? 'success' : o.status === 'In Planning' ? 'warning' : 'neutral'}
                      />
                    )}
                  </td>
                  {canWrite && (
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {!isSmvApproved ? (
                          <button
                            type="button"
                            onClick={() => onQuickOpenIe(o.id)}
                            title="Approve SMV in IE Standards to unlock Line Loading"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                          >
                            <CheckCircle2 className="h-3 w-3" /> Approve SMV
                          </button>
                        ) : alloc.remainingQty > 0 || alloc.allocatedQty === 0 ? (
                          <button
                            type="button"
                            onClick={() => onQuickAssignLine(o.id)}
                            title="Open Line Loading Gantt to assign this style"
                            className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-bold text-teal-800 hover:bg-teal-100"
                          >
                            Assign <ArrowRight className="h-3 w-3" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => openEditModal(o)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          aria-label={`Edit ${o.style_id}`}
                          title="Edit order"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteClick(o)}
                          className="rounded p-1.5 text-red-600 hover:bg-red-50"
                          aria-label={`Delete ${o.style_id}`}
                          title="Delete order"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={canWrite ? 10 : 9} className="px-4 py-8 text-center text-slate-500">
                  No orders match the current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Create / Edit Order Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4">
          <form onSubmit={handleSubmit} className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              {editingOrder ? `Edit Order — ${editingOrder.style_id}` : 'Create New Order / Style'}
            </h3>
            <p className="text-xs text-slate-500">
              {editingOrder
                ? 'Update PO details, quantity, complexity tier, ex-factory date, or status. SMV is managed inside IE Standards & OB.'
                : `Automatically creates a DRAFT IE Standard with Peak Plan Efficiency (${standardPeakPlanEffPct(initialSmv)}%) based on SMV range.`}
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-700">Buyer</span>
                <input required value={buyer} onChange={(e) => setBuyer(e.target.value)} placeholder="e.g. H&M Studio" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Style ID</span>
                <input required value={styleId} onChange={(e) => setStyleId(e.target.value)} placeholder="e.g. ST-1055" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">PO Number</span>
                <input required value={poNo} onChange={(e) => setPoNo(e.target.value)} placeholder="e.g. PO-7810" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Item Category</span>
                <input required value={itemCategory} onChange={(e) => setItemCategory(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Commodity</span>
                <select value={commodity} onChange={(e) => setCommodity(e.target.value as 'WOVEN' | 'KNIT')} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                  <option value="WOVEN">Woven</option>
                  <option value="KNIT">Knit</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Product Complexity</span>
                <select value={complexity} onChange={(e) => setComplexity(e.target.value as StyleComplexity)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                  <option value="BASIC">Basic (5-Pkt / Tee)</option>
                  <option value="SEMI_CRITICAL">Semi-Critical (Shirt / Boys Pant)</option>
                  <option value="CRITICAL">Critical (Cargo / Jacket)</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Order Qty (pcs)</span>
                <input type="number" min={1} required value={qty} onChange={(e) => setQty(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              {editingOrder ? (
                <label className="block">
                  <span className="font-semibold text-slate-700">Status</span>
                  <select value={status} onChange={(e) => setStatus(e.target.value as OrderStyle['status'])} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                    {ORDER_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="block">
                  <span className="font-semibold text-slate-700">Initial Est. SMV (min)</span>
                  <input type="number" step="0.1" min={1} required value={initialSmv} onChange={(e) => setInitialSmv(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                </label>
              )}
              <label className="block">
                <span className="font-semibold text-slate-700">Colors</span>
                <input value={colors} onChange={(e) => setColors(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">Ex-Factory Date</span>
                <input type="date" required value={exFactory} onChange={(e) => setExFactory(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>

              {commodity === 'KNIT' && (
                <>
                  <label className="block">
                    <span className="font-semibold text-slate-700">GSM</span>
                    <input type="number" min={50} value={gsm} onChange={(e) => setGsm(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">Dia (inches, marker width)</span>
                    <input type="number" min={10} value={dia} onChange={(e) => setDia(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">Body Area (m²/pc)</span>
                    <input type="number" step="0.01" value={bodyArea} onChange={(e) => setBodyArea(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">Fabric Loss %</span>
                    <input type="number" step="0.5" value={lossPct} onChange={(e) => setLossPct(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                  </label>
                  <div className="col-span-2 rounded-lg border border-indigo-200 bg-indigo-50 p-2.5 text-[11px] text-indigo-900">
                    Knit Fabric Required (excluding Dia): <strong>{fmtNum(knitFabricKg(bodyArea, gsm, qty, lossPct), 1)} kg</strong>
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => { setShowModal(false); setEditingOrder(null); }} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-[#087F8C] px-4 py-2 text-xs font-bold text-white hover:bg-[#06636D]">
                {editingOrder ? 'Save Changes' : 'Save Order (Draft SMV)'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
