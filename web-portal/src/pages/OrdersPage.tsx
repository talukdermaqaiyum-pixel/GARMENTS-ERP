import React, { useMemo, useState } from 'react';
import { Download, Plus, Search, Shirt, Layers } from 'lucide-react';
import type { ErpDataset, OrderStyle, StyleComplexity, UserRole } from '../types/erp';
import {
  fmtInt,
  fmtNum,
  knitFabricKg,
  requiredMinutes,
  standardPeakPlanEffPct,
} from '../lib/ieFormulas';
import { StatusBadge } from '../components/StatusBadge';
import { downloadCsv } from '../lib/exportCsv';
import { TODAY_ISO } from '../data/seedData';
import { addDaysIso } from '../lib/ieFormulas';

interface Props {
  data: ErpDataset;
  role: UserRole;
  onAddOrder: (order: Omit<OrderStyle, 'id'>, initialSmv: number) => void;
}

export const OrdersPage: React.FC<Props> = ({ data, role, onAddOrder }) => {
  const canWrite = role === 'admin' || role === 'planner';
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [complexityFilter, setComplexityFilter] = useState('ALL');
  const [showModal, setShowModal] = useState(false);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!buyer.trim() || !styleId.trim() || !poNo.trim()) return;
    onAddOrder(
      {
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
        status: 'Open',
      },
      Math.max(1, initialSmv),
    );
    setBuyer('');
    setStyleId('');
    setPoNo('');
    setShowModal(false);
  };

  const handleExport = () => {
    downloadCsv(`garments_mes_orders_${TODAY_ISO}.csv`, [
      ['Buyer', 'Style ID', 'PO Number', 'Item', 'Commodity', 'Complexity', 'Qty', 'SMV', 'Peak Plan Eff%', 'Ex-Factory', 'Status'],
      ...filtered.map((o) => {
        const std = data.standards.find((s) => s.order_style_id === o.id);
        return [
          o.buyer,
          o.style_id,
          o.po_no,
          o.item_category,
          o.commodity,
          o.complexity,
          o.qty,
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
            Maintain buyer, style, PO, complexity tier (Basic / Semi-Critical / Critical), commodity, SMV, and ex-factory dates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExport}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" /> Export CSV
          </button>
          {canWrite && (
            <button
              onClick={() => setShowModal(true)}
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
          <option value="Open">Open</option>
          <option value="In Planning">In Planning</option>
          <option value="Planned">Planned</option>
          <option value="Running">Running</option>
          <option value="Completed">Completed</option>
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
              <th className="px-4 py-3">Order Qty</th>
              <th className="px-4 py-3">SMV / Peak Eff</th>
              <th className="px-4 py-3">Fabric Info</th>
              <th className="px-4 py-3">Ex-Factory</th>
              <th className="px-4 py-3">Assigned Line</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((o) => {
              const std = data.standards.find((s) => s.order_style_id === o.id);
              const plan = data.plans.find((p) => p.order_style_id === o.id);
              const line = plan ? data.lines.find((l) => l.id === plan.line_id) : null;
              const fabricKg = o.commodity === 'KNIT' ? knitFabricKg(o.body_area_m2, o.gsm, o.qty, o.loss_pct) : 0;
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
                  <td className="tnum px-4 py-3 font-bold text-slate-900">{fmtInt(o.qty)}</td>
                  <td className="tnum px-4 py-3">
                    {std ? (
                      <div>
                        <span className="font-bold">{fmtNum(std.smv)}m</span> ·{' '}
                        <span className="text-teal-700">{std.target_eff}%</span>
                        <div className="mt-0.5">
                          <StatusBadge label={std.status} tone={std.status === 'APPROVED' ? 'success' : 'warning'} />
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
                  <td className="px-4 py-3 font-semibold text-slate-700">{line ? `Line ${line.code}` : 'Unassigned'}</td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      label={o.status}
                      tone={o.status === 'Running' ? 'success' : o.status === 'Planned' ? 'info' : 'neutral'}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* New Order Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4">
          <form onSubmit={handleSubmit} className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Create New Order / Style</h3>
            <p className="text-xs text-slate-500">
              Automatically creates a DRAFT IE Standard with Peak Plan Efficiency ({standardPeakPlanEffPct(initialSmv)}%) based on SMV range.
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
              <label className="block">
                <span className="font-semibold text-slate-700">Initial Est. SMV (min)</span>
                <input type="number" step="0.1" min={1} required value={initialSmv} onChange={(e) => setInitialSmv(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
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
              <button type="button" onClick={() => setShowModal(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-[#087F8C] px-4 py-2 text-xs font-bold text-white hover:bg-[#06636D]">
                Save Order (Draft SMV)
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
